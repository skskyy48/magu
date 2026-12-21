#!/usr/bin/env node
// Codex와 Claude Code의 PostToolUse(Bash) 훅. --full은 같은 후보의 모든 로컬 검사를 실행한다.
import { existsSync, readFileSync } from "node:fs";
import { execFile, spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const event = JSON.parse(readFileSync(0, "utf8"));
const command = event.tool_input?.command?.trim() ?? "";
if (!/^git diff --check(\s|$)/.test(command)) process.exit(0);

function git(cwd, ...args) {
  const r = spawnSync("git", args, { cwd, encoding: "utf8", maxBuffer: 16 << 20 });
  return r.status === 0 ? r.stdout : null;
}
const top = git(event.cwd || process.cwd(), "rev-parse", "--show-toplevel");
if (!top || top !== git(root, "rev-parse", "--show-toplevel")) process.exit(0);

const base = (git(root, "merge-base", "origin/main", "HEAD") ?? git(root, "merge-base", "main", "HEAD"))?.trim();
// 템플릿의 AGENTS.md만 있는 디렉터리는 앱으로 세지 않는다.
const all = ["harness"];
for (const area of ["frontend", "admin", "backend"]) {
  const markers = area === "backend" ? ["gradlew", "build.gradle", "build.gradle.kts", "src"] : ["package.json", "src", "app"];
  if (markers.some(file => existsSync(join(root, area, file)))) all.push(area);
}
function select() {
  if (process.argv.includes("--full") || !base) return all;
  // 커밋·인덱스·작업 트리를 따로 읽어 이동 전 경로와 스테이징 뒤 취소한 변경도 포함한다.
  const diff = (...args) => git(root, "diff", "--name-only", "-z", "--no-renames", ...args, "--");
  const lists = [diff(base, "HEAD"), diff("--cached", "HEAD"), diff(),
    git(root, "ls-files", "-z", "--others", "--exclude-standard")];
  if (lists.includes(null)) return all;
  const paths = new Set(lists.join("").split("\0").filter(Boolean));
  if (!paths.size) return all;
  const areas = new Set();
  for (const path of paths) {
    const area = path.split("/")[0];
    // API의 $ref와 테스트가 직접 읽는 예시·약관은 폴더 밖에서도 사용한다.
    if (path.startsWith("docs/examples/") || (area === "_workspace" && !path.endsWith(".md") && !path.endsWith("/requirements.json"))) return all;
    if (path.startsWith("frontend/content/legal/") && all.includes("backend")) areas.add("backend");
    if ([".agents", ".codex", ".claude"].includes(area) || path.endsWith("/AGENTS.md")) areas.add("harness");
    else if (area === "_workspace" || (area === "docs" && path.endsWith(".md")) || path === "AGENTS.md") continue;
    else if (["frontend", "admin", "backend"].includes(area)) areas.add(area);
    else return all;
  }
  return [...areas].sort();
}

const areas = select();
const results = [];
const execute = promisify(execFile);
async function run(name, dir, ...commands) {
  const cwd = join(root, dir);
  const result = { name, passed: false, note: "" };
  results.push(result);
  try {
    let stdout = "", stderr = "";
    for (const [entry, ...args] of commands) {
      if (entry !== "--test" && !existsSync(join(cwd, entry))) {
        result.note = name + " 미실행 (의존성 또는 실행 파일 없음)";
        return;
      }
      const gradle = entry === "./gradlew";
      const output = await execute(gradle ? "python3" : process.execPath,
        gradle ? [join(root, ".agents/scripts/gradle-test.py")] : [entry, ...args],
        { cwd, timeout: gradle ? 540000 : 60000, maxBuffer: 2 << 20 });
      stdout += output.stdout;
      stderr += output.stderr;
    }
    result.passed = true;
    const lines = stdout.split("\n");
    const warnings = name.endsWith("ESLint") ? lines : lines.filter(line => !/^(# Subtest:|ok \d+ )/.test(line) && /warn|경고|미해결|미실행/i.test(line));
    const notes = warnings.filter(line => !(name === "기능 기록" && /^경고: .+: 기준 파일 예외 \(/.test(line)));
    const count = warnings.length - notes.length;
    if (count) notes.unshift(`기준 파일 예외 ${count}건 (상세: node ${records})`);
    const detail = [...notes, stderr].join("\n").trim();
    if (detail) result.note = name + " 통과\n" + detail.slice(-3000);
  } catch (error) {
    const status = error.killed ? "시간 초과" : typeof error.code === "number" ? "실패" : "실행 실패";
    const detail = [error.stdout, error.stderr].join("\n").trim() || error.message;
    result.note = name + " " + status + "\n" + detail.slice(-3000);
  }
}

async function app(dir) {
  const label = dir === "admin" ? "관리자 " : "";
  await run(label + "tsc", dir, ["node_modules/next/dist/bin/next", "typegen"],
    ["node_modules/typescript/bin/tsc", "--noEmit", "--incremental", "false"]);
  await run(label + "ESLint", dir, ["node_modules/eslint/bin/eslint.js", "."]);
  if (dir === "admin") return;
  await run("안 쓰는 코드(knip)", dir, ["node_modules/knip/bin/knip.js", "--no-progress", "--no-config-hints"]);
  await run("중복 코드(jscpd)", dir, ["node_modules/jscpd/run-jscpd.js", "--reporters", "threshold"]);
  await run("Vitest", dir, ["node_modules/vitest/vitest.mjs", "run", "tests/unit"]);
}

// 공통 검사는 다른 영역의 파일 경로·테스트 태그·기능 기록도 참조한다.
const records = ".agents/scripts/check-records.mjs";
const tasks = [
  run("에이전트 동기화", "", [".agents/scripts/sync-agents.mjs", "--check"]),
  run("요구사항 추적", "", [".agents/scripts/check-traceability.mjs"]),
  run("기능 기록", "", base ? [records, "--base", base] : [records]),
  run("문서 경로", "", [".agents/scripts/check-doc-paths.mjs"]),
];
if (areas.includes("harness")) tasks.push(run("하네스 테스트", "", ["--test", ".agents/scripts/*.test.mjs", ".agents/evals/*.test.mjs"]));
if (areas.includes("backend")) tasks.push(run("백엔드 테스트", "backend", ["./gradlew"]));
for (const area of ["frontend", "admin"]) if (areas.includes(area)) tasks.push(app(area));
await Promise.all(tasks);

const summary = `작업 트리 검사 ${results.length}개 중 ${results.filter(r => r.passed).length}개 통과`;
const notes = [summary + " · 공통" + (all.every(area => areas.includes(area)) ? " + 전체" : areas.map(a => " + " + a).join("")),
  ...results.map(r => r.note).filter(Boolean)];
if (areas.includes("frontend")) notes.push("별도 확인 필요 · frontend 관련 pnpm test:e2e, 공용 원자는 pnpm test:storybook");
if (areas.includes("admin")) notes.push("별도 확인 필요 · admin 빌드 후 pnpm test:e2e");
console.log(JSON.stringify({
  hookSpecificOutput: { hookEventName: "PostToolUse", additionalContext: notes.join("\n") },
}));
