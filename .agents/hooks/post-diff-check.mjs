#!/usr/bin/env node
// PostToolUse(Bash) 훅. `git diff --check`를 완료 점검으로 실행하면
// 프런트엔드 tsc·ESLint·안 쓰는 코드·중복 코드, 에이전트 정의 동기화, 요구사항 추적, 기능 기록과 문서 경로를 확인해 결과를 컨텍스트에 넣는다.
// Codex(.codex/hooks.json)와 Claude Code(.claude/settings.json)가 같은 스크립트를 호출한다.
import { existsSync, readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const event = JSON.parse(readFileSync(0, "utf8"));
const command = event.tool_input?.command?.trim() ?? "";
if (!/^git diff --check(\s|$)/.test(command)) process.exit(0);

// 이 저장소 안에서 실행한 명령만 처리한다.
const top = spawnSync("git", ["rev-parse", "--show-toplevel"], { cwd: event.cwd || process.cwd(), encoding: "utf8" });
if (top.status !== 0 || top.stdout.trim() !== spawnSync("git", ["rev-parse", "--show-toplevel"], { cwd: root, encoding: "utf8" }).stdout.trim()) {
  process.exit(0);
}

const run = (name, cwd, entry, args) => {
  if (!existsSync(join(cwd, entry))) return `${name} 미실행 (의존성 없음)`;
  const result = spawnSync(process.execPath, [entry, ...args], { cwd, encoding: "utf8", timeout: 35000, maxBuffer: 131072 });
  const status = result.error ? "실행 실패" : result.status === 0 ? "통과" : "실패";
  const detail = (result.error?.message || [result.stdout, result.stderr].join("\n")).trim().slice(-3000);
  return [`${name} ${status}`, detail].filter(Boolean).join("\n");
};

const frontend = join(root, "frontend");
const results = [
  run("tsc", frontend, "node_modules/typescript/bin/tsc", ["--noEmit", "--incremental", "false"]),
  run("ESLint", frontend, "node_modules/eslint/bin/eslint.js", ["."]),
  run("안 쓰는 코드(knip)", frontend, "node_modules/knip/bin/knip.js", ["--no-progress", "--no-config-hints"]),
  run("중복 코드(jscpd)", frontend, "node_modules/jscpd/run-jscpd.js", ["--reporters", "threshold"]),
  run("에이전트 동기화", root, ".agents/scripts/sync-agents.mjs", ["--check"]),
  run("요구사항 추적", root, ".agents/scripts/check-traceability.mjs", []),
  run("기능 기록", root, ".agents/scripts/check-records.mjs", []),
  run("문서 경로", root, ".agents/scripts/check-doc-paths.mjs", []),
];

console.log(JSON.stringify({
  hookSpecificOutput: {
    hookEventName: "PostToolUse",
    additionalContext: "현재 작업 트리 검사 결과\n" + results.join("\n"),
  },
}));
