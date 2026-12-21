#!/usr/bin/env node
// 신뢰하는 스크립트를 검토할 저장소 루트에서 실행한다. 기본 출력은 임시 디렉터리 경로다.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { lstatSync, mkdirSync, mkdtempSync, readFileSync, readlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { fileURLToPath } from "node:url";

const { values, positionals } = parseArgs({
  options: {
    handoff: { type: "boolean" }, reuse: { type: "string" }, digest: { type: "string" },
    base: { type: "string", default: "HEAD" }, head: { type: "string" }, staged: { type: "boolean" },
  },
  allowPositionals: true,
});
if (values.staged && values.head) throw new Error("--staged와 --head는 함께 쓸 수 없다");
const exec = (cmd, args) => execFileSync(cmd, args, { maxBuffer: 64 << 20 });
const git = (...args) => exec("git", args).toString();
const sha = (ref) => {
  const [prefix, commit] = git("rev-parse", "--show-prefix", "--verify", "--end-of-options", ref + "^{commit}").split("\n");
  if (prefix || !commit) throw new Error("저장소 루트에서 실행한다");
  return commit;
};
const base = sha(values.base);
const head = (values.head ?? "HEAD") === values.base ? base : sha(values.head ?? "HEAD");
const mode = values.head ? "commit" : values.staged ? "staged" : "worktree";
const paths = positionals.map((p) => ":(literal)" + p);
if (mode === "worktree") paths.push(":(exclude)_workspace/reviews/**/REVIEW_REPORT.md");
const range = values.head ? [base, head] : values.staged ? ["--cached", base] : [base];
const diff = (...args) => exec("git", ["diff", "--no-ext-diff", "--no-textconv", "-M", ...args, ...range, "--", ...paths]);
const fields = (data) => data.toString().split("\0").slice(0, -1);
const untracked = () => mode === "worktree" ? fields(git("ls-files", "--others", "--exclude-standard", "-z", "--", ...paths)) : [];
const read = (path) => {
  const stat = lstatSync(path);
  if (stat.isSymbolicLink()) return readlinkSync(path, { encoding: "buffer" });
  if (!stat.isFile()) throw new Error("일반 파일이 아닌 변경은 직접 확인한다");
  return readFileSync(path);
};

function fingerprint() {
  const hash = createHash("sha256").update(JSON.stringify([mode, base, head, paths])).update(diff("--binary"));
  for (const path of untracked()) {
    hash.update(JSON.stringify([path, lstatSync(path).mode, createHash("sha256").update(read(path)).digest("hex")]));
  }
  return hash.digest("hex");
}

const snapshot = fingerprint();
function receipt(out) {
  const input = readFileSync(join(out, "input.json"), "utf8");
  const changes = readFileSync(join(out, "changes.json"), "utf8");
  const digest = createHash("sha256").update(JSON.stringify([input, changes])).digest("hex");
  if (JSON.parse(input).snapshot !== snapshot || (values.reuse && digest !== values.digest))
    throw new Error("변경본 또는 인계 자료 불일치. 다시 수집한다");
  return { out, digest };
}
if (values.reuse) {
  const result = receipt(values.reuse);
  console.log(values.handoff ? JSON.stringify(result) : result.out);
  process.exit(0);
}
const changes = [];
const stats = fields(diff("--numstat", "-z"));
const names = fields(diff("--name-status", "-z"));
let i = 0;
let j = 0;
const count = (n) => n === "-" ? null : Number(n);
while (i < names.length) {
  const status = names[i++][0];
  const from = status === "R" ? names[i++] : undefined;
  const path = names[i++];
  const [added, removed] = stats[j++].split("\t");
  if (from) j += 2;
  changes.push({ status, from, path, added: count(added), removed: count(removed) });
}
for (const path of untracked()) {
  const data = read(path);
  const added = data.includes(0) ? null : data.toString().split("\n").length - Number(!data.length || data.at(-1) === 10);
  changes.push({ status: "?", path, added, removed: 0 });
}
const gate = fileURLToPath(new URL("check-test-gates.mjs", import.meta.url));
const flags = values.head ? ["--head", head] : values.staged ? ["--staged"] : [];
const gates = JSON.parse(exec(process.execPath, [gate, "--root", process.cwd(), "--base", base, ...flags, "--locations", "--", ...paths]));
if (mode !== "commit" && snapshot !== fingerprint()) throw new Error("수집 중 변경됨. 검토 자료를 다시 수집한다");
const files = changes.flatMap(({ from, path }) => from ? [from, path] : [path]);
const areas = [...new Set(files.map((file) => file.split("/")[0]))];
const rules = ["AGENTS.md"];
if (areas.includes("admin") || areas.includes("frontend")) rules.push("frontend/AGENTS.md");
if (areas.includes("backend")) rules.push("backend/AGENTS.md");
const out = mkdtempSync(join(tmpdir(), "magu-review-"));
mkdirSync(join(out, "checks"));
const save = (name, value) => writeFileSync(join(out, name), JSON.stringify(value, null, 2) + "\n");
save("changes.json", changes);
save("input.json", { mode, base_sha: base, head_sha: head, snapshot, paths: positionals, areas, rules, gates });
console.log(values.handoff ? JSON.stringify(receipt(out)) : out);
