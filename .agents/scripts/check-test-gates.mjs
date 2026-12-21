#!/usr/bin/env node
// diff에서 테스트와 검사를 약하게 만들어 통과시키는 변경을 찾아 표시한다.
//   테스트 삭제 — 테스트 파일에서 지운 test()·it()·describe() 제목이나 Java 테스트 메서드가 diff의 다른 곳에 다시 생기지 않았다. 지운 테스트 파일도 포함한다.
//   건너뛰기   — .skip·.only·.fixme·.todo, xit·fit 계열, @Disabled를 새로 붙였다.
//   단언 감소   — 테스트 파일에서 지운 단언(expect·assert·verify·andExpect) 줄이 추가한 줄보다 많다.
//   검사 억제   — eslint-disable, @ts-ignore·@ts-expect-error·@ts-nocheck, @SuppressWarnings, 커버리지 제외 주석을 새로 넣었다.
//   검사 설정   — 테스트 러너·린트(크기 기준선 포함)·안 쓰는 코드·중복 코드·타입·빌드·CI 설정에서 줄을 지우거나 바꿨다.
// 표시는 판정이 아니다. 리뷰어가 표시마다 "실패를 숨기려는 변경인가, diff 안의 근거로 정당한가"를 읽고 판단한다.
// 그래서 표시가 있어도 종료 코드는 0이다. 사용법 오류와 git 실패만 2로 끝난다.
// 사용: node .agents/scripts/check-test-gates.mjs --base <rev> [--head <rev> | --staged] [--root <저장소>]
//       기본 작업 트리, --staged는 인덱스만 비교한다. --locations는 표시와 위치만 JSON으로 출력한다.
import { spawnSync } from "node:child_process";
import { lstatSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const args = process.argv.slice(2);
const paths = args.includes("--") ? args.splice(args.indexOf("--") + 1) : [];
const staged = args.includes("--staged");
const opt = (name) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};
const root = opt("--root") ?? join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const base = opt("--base");
const head = opt("--head");
if (!base || (head && staged)) {
  console.error("사용: check-test-gates.mjs --base <rev> [--head <rev> | --staged] [--root <저장소>]");
  process.exit(2);
}

const git = (...a) => {
  const r = spawnSync("git", ["-c", "core.quotePath=false", ...a], { cwd: root, encoding: "utf8", maxBuffer: 64 << 20 });
  if (r.status !== 0) {
    console.error(`git ${a.join(" ")} 실패: ${r.stderr.trim()}`);
    process.exit(2);
  }
  return r.stdout;
};
const range = [...(head ? [`${base}..${head}`] : staged ? ["--cached", base] : [base]), "--", ...paths];
const diffOpts = ["--no-ext-diff", "--no-textconv", "-M"];

const isTest = (f) => /(^|\/)(tests?|__tests__|e2e)\/|\.(spec|test)\.[cm]?[jt]sx?$|Tests?\.java$/.test(f);
const isConfig = (f) =>
  /(^|\/)(playwright|vitest|vite|jest)\.config\.[cm]?[jt]s$|(^|\/)eslint\.config\.[cm]?[jt]s$|(^|\/)eslint-baseline\.json$|(^|\/)knip\.jsonc?$|(^|\/)\.jscpd\.json$|(^|\/)\.eslintrc|(^|\/)tsconfig[^/]*\.json$|(^|\/)build\.gradle(\.kts)?$|^\.github\/workflows\//.test(f);

const jsTest = /^\s*(?:test|it|describe)(?:\.(?:describe|serial|parallel|only|skip|fixme|todo|fail|concurrent|each\([^)]*\)))*\s*\(\s*(['"`])(.*?)\1/;
const javaTest = /^\s*(?:(?:public|protected|private)\s+)?void\s+(\w+)\s*\(/;
const skip = /\b(?:test|it|describe)(?:\.\w+)*\.(?:skip|only|fixme|todo)\b|\b(?:xit|xtest|xdescribe|fit|fdescribe)\s*\(|@Disabled\b/;
const assertion = /\bexpect\s*\(|\bassert\w*\s*\(|\bverify\s*\(|\.andExpect\s*\(/;
const suppress = /eslint-disable|@ts-(?:ignore|expect-error|nocheck)\b|@SuppressWarnings\b|(?:istanbul|c8|v8) ignore/;

// 파일별로 지운 줄과 추가한 줄을 줄 번호와 함께 모은다.
const files = new Map();
const deleted = new Set();
for (const line of git("diff", ...diffOpts, "--name-status", ...range).split("\n")) {
  const [status, path] = line.split("\t");
  if (status === "D") deleted.add(path);
}
let cur = null;
let oldLine = 0;
let newLine = 0;
for (const line of git("diff", ...diffOpts, "-U0", ...range).split("\n")) {
  if (line.startsWith("diff --git ")) cur = null;
  else if (line.startsWith("--- ")) {
    const path = line.slice(4).split("\t")[0].replace(/^a\//, "");
    if (path !== "/dev/null") cur = { path, removed: [], added: [] };
  } else if (line.startsWith("+++ ")) {
    const path = line.slice(4).split("\t")[0].replace(/^b\//, "");
    cur = { ...(cur ?? { removed: [], added: [] }), path: path === "/dev/null" ? cur.path : path };
    files.set(cur.path, cur);
  } else if (line.startsWith("@@")) {
    const m = line.match(/^@@ -(\d+)(?:,\d+)? \+(\d+)/);
    oldLine = Number(m[1]);
    newLine = Number(m[2]);
  } else if (cur && line.startsWith("-")) cur.removed.push({ n: oldLine++, text: line.slice(1) });
  else if (cur && line.startsWith("+")) cur.added.push({ n: newLine++, text: line.slice(1) });
}

// 작업 트리 비교는 추적하지 않는 새 파일을 모두 추가한 줄로 본다.
if (!head && !staged) {
  for (const path of git("ls-files", "--others", "--exclude-standard", "-z", "--", ...paths).split("\0").filter(Boolean)) {
    if (!lstatSync(join(root, path)).isFile()) continue;
    const text = readFileSync(join(root, path), "utf8");
    files.set(path, { path, removed: [], added: text.split("\n").map((t, i) => ({ n: i + 1, text: t })) });
  }
}

const testKey = (text) => {
  const m = text.match(jsTest) ?? text.match(javaTest);
  return m ? (m[2] ?? m[1]) : null;
};
const addedKeys = new Set();
for (const f of files.values()) if (isTest(f.path)) for (const a of f.added) addedKeys.add(testKey(a.text));

const marks = [];
const mark = (kind, where, detail) => marks.push({ kind, where, detail: detail.trim().replace(/\|/g, "\\|").slice(0, 120) });

// 이 검사와 그 테스트는 탐지 패턴을 문자열로 담고 있어 스스로를 표시하므로 보지 않는다.
const self = /^\.agents\/scripts\/check-test-gates(\.test)?\.mjs$/;

for (const f of files.values()) {
  if (self.test(f.path)) continue;
  const test = isTest(f.path);
  if (test && deleted.has(f.path)) {
    const count = f.removed.filter((r) => testKey(r.text)).length;
    mark("테스트 삭제", f.path, `테스트 파일 삭제 (테스트 선언 ${count}개)`);
    continue;
  }
  if (test) {
    for (const r of f.removed) {
      const key = testKey(r.text);
      if (key && !addedKeys.has(key)) mark("테스트 삭제", `${f.path}:${r.n} (base)`, r.text);
    }
    const removedSkips = new Set(f.removed.filter((r) => skip.test(r.text)).map((r) => r.text.trim()));
    for (const a of f.added) if (skip.test(a.text) && !removedSkips.has(a.text.trim())) mark("건너뛰기", `${f.path}:${a.n}`, a.text);
    const gone = f.removed.filter((r) => assertion.test(r.text));
    const kept = f.added.filter((a) => assertion.test(a.text)).length;
    if (gone.length > kept) mark("단언 감소", `${f.path}:${gone[0].n} (base)`, `단언 삭제 ${gone.length}, 추가 ${kept}`);
  }
  for (const a of f.added) if (suppress.test(a.text)) mark("검사 억제", `${f.path}:${a.n}`, a.text);
  if (isConfig(f.path) && f.removed.length) mark("검사 설정", `${f.path}:${f.removed[0].n} (base)`, `삭제 ${f.removed.length}줄, 추가 ${f.added.length}줄`);
}

if (args.includes("--locations")) {
  console.log(JSON.stringify(marks.map(({ kind, where }) => ({ kind, where }))));
} else {
  if (marks.length) {
    console.log("| 표시 | 위치 | 내용 |\n|---|---|---|");
    for (const m of marks) console.log(`| ${m.kind} | ${m.where} | ${m.detail} |`);
    console.log("");
  }
  const counts = Object.entries(Object.groupBy(marks, (m) => m.kind)).map(([k, v]) => `${k} ${v.length}`);
  console.log(`테스트 약화 검사: 표시 ${marks.length}건${counts.length ? ` (${counts.join(", ")})` : ""}`);
}
