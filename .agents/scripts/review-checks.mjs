// 신뢰 기준의 검사 목록만 사용한다. 실행은 자격증명 없는 격리 사본에서만 명시적으로 요청한다.
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { rows } from "./feature-record.mjs";

const commands = {
  frontend: ["lint", "typecheck", "check:unused", "check:duplicates"],
  admin: ["lint", "typecheck"],
  backend: ["java-static", "complexity", "duplicates"],
};

export function plan(input, environment, evidence = []) {
  return Object.entries(commands).filter(([area]) => input.areas.includes(area)).flatMap(([area, checks]) =>
    checks.map((command) => ({
      area, command,
      external: area === "backend",
      reuse: area !== "backend" && Boolean(environment && input.snapshot) && evidence.some((e) =>
        e.snapshot === input.snapshot && e.environment === environment && e.area === area &&
        e.command === command && e.status === "pass" && e.exit_code === 0),
    })),
  );
}

// 자동 실행할 수 없는 검사도 두 검토 경로의 필수 목록에 남긴다.
function criticalChecks(input) {
  const statics = plan(input).map(({ area, command }) => area + ":" + command);
  if (!statics.length) statics.push("shared:static");
  return [
    ...statics.map(id => [id, "static-analyzer"]),
    ...["owasp", "secrets", "dependencies"].map(id => ["security:" + id, "security-auditor"]),
  ];
}

function revision(input) {
  const commit = input.mode === "commit";
  const value = commit ? input.head_sha : input.snapshot;
  if (!(commit ? /^[a-f0-9]{40}$/ : /^[a-f0-9]{64}$/).test(value)) throw Error("검토 후보 확인 필요");
  return value;
}

export function criticalTemplate(input) {
  return ["## 고위험 검사", "| 검사 | 담당 | 후보 | 결과 | 근거 |", "|---|---|---|---|---|",
    ...criticalChecks(input).map(([id, role]) => `| ${id} | ${role} | ${revision(input)} | skipped | - |`),
  ].join("\n");
}

export function criticalGaps(input, report) {
  const results = rows(report, "고위험 검사");
  const checks = criticalChecks(input);
  const gaps = [];
  if (results.length !== checks.length) gaps.push("행 수 불일치");
  for (const [id, role] of checks) {
    const matches = results.filter(row => row[0] === id);
    const [, owner, rev, status, proof] = matches[0] ?? [];
    if (matches.length !== 1 || matches[0].length !== 5 || role !== owner || rev !== revision(input) ||
        status !== "pass" || !proof || /^(?:-|없음|미확인|미실행|미설정|TODO|N\/A|pass|skipped|error|fail)$/i.test(proof))
      gaps.push(id);
  }
  return gaps;
}

const hash = data => createHash("sha256").update(data).digest("hex");

// 해시는 리더가 이번 실행에서 직접 보관한 값만 사용한다.
function verifiedEvidence({ input, evidence, digest }) {
  if (!evidence || !digest) return [];
  try {
    const raw = readFileSync(evidence);
    if (hash(raw) !== digest) return [];
    return JSON.parse(raw).filter(row => {
      try { return row.run === resolve(input) && hash(readFileSync(row.log)) === row.log_sha256; }
      catch { return false; }
    });
  } catch { return []; }
}

if (existsSync(process.argv[1]) && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { values } = parseArgs({ options: {
    critical: { type: "boolean" }, report: { type: "string" },
    input: { type: "string" }, environment: { type: "string" }, evidence: { type: "string" },
    isolated: { type: "boolean" }, digest: { type: "string" },
  } });
  const read = (file) => JSON.parse(readFileSync(file, "utf8"));
  const input = read(join(values.input, "input.json"));
  if (values.critical || values.report) {
    if (values.isolated) throw Error("실행과 고위험 판정은 별도 명령으로 진행한다");
    if (!values.report) console.log(criticalTemplate(input));
    else {
      const gaps = criticalGaps(input, readFileSync(values.report, "utf8"));
      if (gaps.length) {
        console.error("고위험 검사 미완료: " + gaps.join(", "));
        process.exitCode = 1;
      } else console.log("고위험 검사 기록 확인");
    }
    process.exit(process.exitCode ?? 0);
  }
  const verified = verifiedEvidence(values);
  const checks = plan(input, values.environment, verified);
  const git = (...args) => execFileSync("git", args, { encoding: "utf8" }).trim();
  if (values.isolated && (!values.environment || input.mode !== "commit" || git("rev-parse", "HEAD") !== input.head_sha ||
      git("status", "--porcelain") || git("rev-parse", "--show-prefix"))) {
    throw new Error("격리 실행은 환경이 지정된 깨끗한 후보 커밋 루트에서만 가능하다");
  }
  const results = [];
  const reused = [];
  let dir = join(values.input, "checks");
  if (values.isolated && checks.some(c => !c.external && !c.reuse) && existsSync(join(dir, "results.json")))
    dir = mkdtempSync(join(dir, "retry-"));
  for (const { area, command, reuse, external } of checks) {
    if (external) {
      console.log(area, command, "skipped (별도 정적 분석 근거 필요)");
      if (values.isolated) process.exitCode = 1;
      continue;
    }
    if (reuse || !values.isolated) {
      if (reuse) reused.push(verified.find(e => e.area === area && e.command === command));
      console.log(area, command, reuse ? "reuse" : "skipped");
      continue;
    }
    const result = spawnSync("pnpm", ["run", command], { cwd: area, timeout: 120000, maxBuffer: 8 << 20 });
    const log = join(dir, area + "-" + command.replace(":", "-") + ".log");
    const output = Buffer.concat([result.stdout ?? Buffer.alloc(0), result.stderr ?? Buffer.alloc(0)]);
    writeFileSync(log, output, { flag: "wx", mode: 0o600 });
    console.log(area, command, result.error ? result.error.code : result.status, log);
    results.push({
      run: resolve(values.input), area, command, snapshot: input.snapshot, environment: values.environment,
      status: result.error ? "error" : result.status === 0 ? "pass" : "fail", exit_code: result.status, log, log_sha256: hash(output),
    });
    if (result.status !== 0) process.exitCode = 1;
  }
  if (results.length) {
    const file = join(dir, "results.json");
    const raw = JSON.stringify([...reused, ...results], null, 2);
    writeFileSync(file, raw, { flag: "wx", mode: 0o600 });
    console.log("results", file, "digest", hash(raw));
  }
}
