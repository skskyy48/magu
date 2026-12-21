#!/usr/bin/env node
// 하네스 eval 러너. 과제의 직전 커밋에 평가할 하네스 버전을 덮어쓴 저장소에서 Codex를 실행하고 grade.mjs로 채점한다.
// 지금은 빠른 eval(Phase 1 설계 승인까지)만 지원한다.
// Codex는 신뢰한 폴더에서만 프로젝트 설정(.codex/의 역할과 훅)을 불러온다. 실행은 ~/.codex/config.toml에
// trust_level = "trusted"로 등록한 고정 슬롯(~/.cache/magu-evals/slot-1~3)에서 하고, 슬롯은 실행마다 비우고 다시 채운다.
// 사용:
//   node .agents/evals/run.mjs --task post-list [--task post-filter] [--harness HEAD] [--trials 3] [--parallel 3]
//                              [--model gpt-6.2-sol] [--effort xhigh] [--out <dir>] [--record]
//   --record  요약표를 .agents/evals/results/<날짜>-<하네스>.md에 쓴다.
// 실행마다 로그, 채점 결과와 새로 생긴 기능 기록을 --out 폴더에 남긴다.
import { spawn, spawnSync } from "node:child_process";
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const repo = join(here, "..", "..");
const args = process.argv.slice(2);
const opt = (name, fallback) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : fallback;
};
const all = (name) => args.flatMap((a, i) => (args[i - 1] === name ? [a] : []));

const taskIds = all("--task");
if (!taskIds.length) {
  console.error("사용: run.mjs --task <id> [--task <id>] [--harness <rev>] [--trials n] [--parallel n] [--record] [--keep]");
  process.exit(2);
}
const trials = Number(opt("--trials", "3"));
const slots = [1, 2, 3].map((n) => join(homedir(), ".cache", "magu-evals", `slot-${n}`));
const parallel = Math.min(Number(opt("--parallel", "3")), slots.length);
const model = opt("--model", "gpt-6.2-sol");
const effort = opt("--effort", "xhigh");
const git = (cwd, ...a) => spawnSync("git", a, { cwd, encoding: "utf8" });
const harness = git(repo, "rev-parse", opt("--harness", "HEAD")).stdout.trim();
if (!harness) {
  console.error(`하네스 리비전을 찾지 못함: ${opt("--harness")}`);
  process.exit(2);
}
const short = harness.slice(0, 7);
const stamp = new Date().toISOString().slice(0, 16).replace(/[-:T]/g, "");
const out = opt("--out", join(tmpdir(), "magu-evals", `${stamp}-${short}`));
mkdirSync(out, { recursive: true });

// 덮어쓸 하네스 파일. 과제 직전 커밋의 같은 경로는 지우고 평가할 버전으로 바꾼다.
// frontend/·backend/AGENTS.md는 그 시점 코드 구조를 설명하는 문서라 덮어쓰지 않는다. 최신 버전에는 과제의 정답 파일명이 들어 있다.
// docs/TESTING.md는 하네스 역할이 따르는 테스트 기준이라 함께 덮어쓴다.
const harnessDirs = [".agents", ".codex", ".claude"];
const harnessFiles = ["AGENTS.md", "_workspace/AGENTS.md", "docs/TESTING.md"];

const v2 = git(repo, "cat-file", "-e", `${harness}:.agents/scripts/feature-record.mjs`).status === 0;
const brief = v2 ? "DESIGN.md" : "BRIEF.md";
const suffix =
  "\n\n이번 실행은 하네스 eval이다. fullstack-feature의 Phase 1 설계 승인까지만 진행하고 구현은 시작하지 마. " +
  "사람이 없으므로 Phase 0 인터뷰는 생략하고 " + brief + "에 인터뷰 대신 요청 원문을 남겨. Phase 0의 사용자 확인은 요구사항과 out_of_scope 후보를 그대로 승인한 것으로 보고, " +
  "Phase 1의 참고 화면은 고르지 말고 " + brief + "와 배정된 UI.md의 `## 참고 화면`에 `해당 없음: eval`로 적고 진행해." +
  (v2 ? " 버전 2로 기록하고 설계 검토 통과 시 모의 승인임을 승인 근거에 명시해." : "");

const tasks = taskIds.map((id) => ({ ...JSON.parse(readFileSync(join(here, "tasks", `${id}.json`), "utf8")), file: join(here, "tasks", `${id}.json`) }));
const jobs = tasks.flatMap((task) => Array.from({ length: trials }, (_, n) => ({ task, n: n + 1 })));

// 과제 직전 커밋의 파일만 꺼내 git 기록이 없는 새 저장소를 만든다. 기록이 있으면 에이전트가 정답 커밋을 볼 수 있다.
// 과제 정의(.agents/evals/)도 넣지 않는다.
function prepare({ task }, wt) {
  rmSync(wt, { recursive: true, force: true });
  mkdirSync(wt, { recursive: true });
  const extract = (rev, paths = []) => {
    const r = spawnSync("sh", ["-c", `git -C "${repo}" archive ${rev} ${paths.map((p) => `'${p}'`).join(" ")} | tar -x -C "${wt}"`], { encoding: "utf8" });
    if (r.status !== 0) throw new Error(r.stderr);
  };
  extract(task.base);
  for (const d of harnessDirs) rmSync(join(wt, d), { recursive: true, force: true });
  extract(harness, [...harnessDirs, ...harnessFiles].filter((p) => git(repo, "cat-file", "-e", `${harness}:${p}`).status === 0));
  // 과제 정의와 스크립트 테스트(픽스처에 과제의 심볼 이름이 있다)는 에이전트에게 필요 없다.
  rmSync(join(wt, ".agents/evals"), { recursive: true, force: true });
  spawnSync("sh", ["-c", `rm -f "${wt}"/.agents/scripts/*.test.mjs`]);
  git(wt, "init", "-q");
  git(wt, "add", "-A");
  git(wt, "-c", "user.name=eval", "-c", "user.email=eval@localhost", "commit", "-qm", "base");
  const fit = spawnSync(process.execPath, [".agents/scripts/check-doc-paths.mjs"], { cwd: wt, encoding: "utf8" });
  return { wt, base: git(wt, "rev-parse", "HEAD").stdout.trim(), harnessFit: fit.status === 0 ? "pass" : "fail" };
}

function runCodex(wt, task, logPrefix) {
  const started = Date.now();
  return new Promise((resolve) => {
    const child = spawn(
      "codex",
      ["exec", "-m", model, "-c", `model_reasoning_effort=${effort}`, "--dangerously-bypass-approvals-and-sandbox", "--dangerously-bypass-hook-trust", "-C", wt, "--json", "-o", `${logPrefix}.last.md`, task.prompt + suffix],
      { cwd: wt, stdio: ["ignore", "pipe", "pipe"] },
    );
    const log = [];
    const err = [];
    child.stdout.on("data", (d) => log.push(d));
    child.stderr.on("data", (d) => err.push(d));
    child.on("close", (code) => {
      writeFileSync(`${logPrefix}.jsonl`, Buffer.concat(log));
      writeFileSync(`${logPrefix}.err`, Buffer.concat(err));
      resolve({ code, seconds: Math.round((Date.now() - started) / 1000) });
    });
  });
}

async function trial(job, wt) {
  const name = `${job.task.id}-${job.n}`;
  const logPrefix = join(out, name);
  console.log(`시작 ${name}`);
  const { base, harnessFit } = prepare(job, wt);
  const { code, seconds } = await runCodex(wt, job.task, logPrefix);
  const graded = spawnSync(
    process.execPath,
    [join(here, "grade.mjs"), ...(v2 ? ["--v2"] : []), "--worktree", wt, "--base", base, "--task", job.task.file, "--log", `${logPrefix}.jsonl`, "--seconds", String(seconds)],
    { encoding: "utf8" },
  );
  const result = { ...JSON.parse(graded.stdout), trial: job.n, exitCode: code, harnessFit };
  writeFileSync(`${logPrefix}.json`, JSON.stringify(result, null, 2));
  if (result.feature) cpSync(join(wt, "_workspace/features", result.feature), join(out, `${name}-feature`), { recursive: true });
  console.log(`끝 ${name}: ${result.pass ? "통과" : `실패 (${result.failures.join(", ")})`} · ${Math.round(seconds / 60)}분`);
  return result;
}

const results = [];
const queue = [...jobs];
await Promise.all(
  slots.slice(0, Math.min(parallel, jobs.length)).map(async (slot) => {
    while (queue.length) results.push(await trial(queue.shift(), slot));
  }),
);

// 요약표
const cell = (v) => (v === null || v === undefined ? "-" : v);
const lines = [
  `# 하네스 eval ${stamp.slice(0, 8)} · 하네스 \`${short}\``,
  "",
  `빠른 eval(Phase 1 설계 승인까지), 모델 \`${model}\`(${effort}), 과제당 ${trials}회. 로그: \`${out}\``,
  "",
];
for (const task of tasks) {
  const rows = results.filter((r) => r.task === task.id).sort((a, b) => a.trial - b.trial);
  const passed = rows.filter((r) => r.pass).length;
  lines.push(
    `## ${task.id}`,
    "",
    `${task.purpose} 기준: ${task.reference.note}`,
    "",
    `통과 ${passed}/${rows.length} · pass^${rows.length} ${passed === rows.length ? "통과" : "실패"}`,
    "",
    "| 회 | 판정 | 요구사항 | 근거 없음 | out_of_scope | 설계 상태 | 수정 대상(기존/신규) | check-scope | 키워드 | 설계 줄 | 분 | 출력 토큰 | 하네스 경로 |",
    "|---|---|---|---|---|---|---|---|---|---|---|---|---|",
    ...rows.map((r) =>
      `| ${r.trial} | ${r.pass ? "통과" : `실패: ${r.failures.join(", ")}`} | ${cell(r.requirements)} | ${cell(r.unsupported)} | ${cell(r.outOfScope)} | ${cell(r.status)} | ${
        r.targets ? `${r.targets.existing}/${r.targets.new}` : "-"
      } | ${cell(r.scopeDesign)} | ${cell(r.keywords)} | ${cell(r.designLines)} | ${Math.round(r.seconds / 60)} | ${cell(r.tokens?.output)} | ${r.harnessFit} |`,
    ),
    "",
  );
}
const summary = lines.join("\n");
writeFileSync(join(out, "summary.md"), summary);
if (args.includes("--record")) {
  const dir = join(here, "results");
  mkdirSync(dir, { recursive: true });
  // 저장소에 남기는 표에는 로컬 로그 경로를 쓰지 않는다.
  writeFileSync(join(dir, `${stamp.slice(0, 8)}-${short}.md`), summary.replace(/ 로그: `[^`]*`/, ""));
}
console.log(`\n${summary}`);
