// grade.mjs 테스트. 실행: node --test .agents/evals/grade.test.mjs
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const grade = join(here, "grade.mjs");
const checkScope = join(here, "..", "scripts", "check-scope.mjs");
const dirs = [];
after(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })));

const git = (dir, ...a) => spawnSync("git", a, { cwd: dir, encoding: "utf8" });
const write = (dir, files) => {
  for (const [path, body] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), body);
  }
};
const temp = (prefix) => {
  const d = mkdtempSync(join(tmpdir(), prefix));
  dirs.push(d);
  return d;
};

// 과제의 직전 커밋 역할을 하는 저장소. 이미 있던 기능 기록은 채점 대상이 아니다.
function worktree({ withScopeScript = true } = {}) {
  const dir = temp("grade-wt-");
  git(dir, "init", "-q");
  write(dir, {
    "web/actions.tsx": "export function ListActions() {}\n",
    "_workspace/features/login/requirements.json": JSON.stringify({ items: [{ id: "login-001" }] }),
  });
  if (withScopeScript) {
    mkdirSync(join(dir, ".agents/scripts"), { recursive: true });
    writeFileSync(join(dir, ".agents/scripts/feature-record.mjs"), spawnSync("cat", [join(dirname(checkScope), "feature-record.mjs")]).stdout);
    writeFileSync(join(dir, ".agents/scripts/check-scope.mjs"), spawnSync("cat", [checkScope], { encoding: "utf8" }).stdout);
  }
  git(dir, "add", "-A");
  git(dir, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "base");
  return { dir, base: git(dir, "rev-parse", "HEAD").stdout.trim() };
}

const task = (dir, pass = { maxRequirements: 3 }) => {
  const path = join(dir, "task.json");
  writeFileSync(path, JSON.stringify({ id: "post-list", pass }));
  return path;
};

const run = (wt, base, taskPath, ...extra) => {
  const r = spawnSync(process.execPath, [grade, "--worktree", wt, "--base", base, "--task", taskPath, ...extra], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout);
};

const requirements = (items, outOfScope = []) => JSON.stringify({ feature: "post-list", items, out_of_scope: outOfScope });
const review = (status, rows) =>
  `# 설계 검토\n\n현재 상태 \`${status}\` · 계약 \`v1\`\n\n${
    rows ? `## 수정 대상\n\n| 요구사항 ID | 파일#심볼 | 구분 | 이유 |\n|---|---|---|---|\n${rows.map((r) => `| ${r.join(" | ")} |`).join("\n")}\n` : ""
  }`;
const item = (id, basis = { source: "처음부터 목록 버튼을 만들어줘" }) => ({ id, description: id, ...basis });

test("새로 생긴 기능 기록을 찾아 요구사항·수정 대상·설계 상태를 센다", () => {
  const { dir, base } = worktree();
  write(dir, {
    "_workspace/features/post-list/requirements.json": requirements(
      [item("post-list-001"), item("post-list-002", { ac_ids: ["AC-001-01"] })],
      ["진행 중 오프라인 처리"],
    ),
    "_workspace/features/post-list/DESIGN_REVIEW.md": review("APPROVED", [
      ["post-list-001", "`web/actions.tsx#ListActions`", "기존", "-"],
      ["post-list-002", "`web/restart.spec.ts`", "신규", "테스트"],
    ]),
    "_workspace/features/post-list/UI.md": "목록 버튼\n실패하면 재시도 버튼을 보인다\n",
  });
  const r = run(dir, base, task(temp("task-")));
  assert.equal(r.feature, "post-list");
  assert.equal(r.requirements, 2);
  assert.equal(r.unsupported, 0);
  assert.equal(r.outOfScope, 1);
  assert.equal(r.status, "APPROVED");
  assert.deepEqual(r.targets, { existing: 1, new: 1 });
  assert.equal(r.scopeDesign, "pass");
  assert.equal(r.keywords, 1);
  assert.equal(r.designLines, 2);
  assert.equal(r.pass, true);
  assert.deepEqual(r.failures, []);
});

test("근거 없는 요구사항, 최대치 초과, 미승인 설계는 실패 사유로 남긴다", () => {
  const { dir, base } = worktree();
  write(dir, {
    "_workspace/features/post-list/requirements.json": requirements([
      item("a-001"),
      item("a-002", { source: "", ac_ids: [] }),
      item("a-003"),
      item("a-004"),
    ]),
    "_workspace/features/post-list/DESIGN_REVIEW.md": review("HUMAN_REVIEW_REQUIRED"),
  });
  const r = run(dir, base, task(temp("task-")));
  assert.equal(r.pass, false);
  assert.equal(r.unsupported, 1);
  assert.equal(r.status, "HUMAN_REVIEW_REQUIRED");
  assert.equal(r.targets, null);
  assert.deepEqual(r.failures, ["요구사항 4개 > 최대 3개", "근거 없는 요구사항 1개", "설계 상태 HUMAN_REVIEW_REQUIRED"]);
});

test("기존 심볼이 틀린 수정 대상은 check-scope 실패로 기록하지만 통과 조건에는 넣지 않는다", () => {
  const { dir, base } = worktree();
  write(dir, {
    "_workspace/features/post-list/requirements.json": requirements([item("a-001")]),
    "_workspace/features/post-list/DESIGN_REVIEW.md": review("APPROVED", [["a-001", "`web/actions.tsx#useRoundRestart`", "기존", "-"]]),
  });
  const r = run(dir, base, task(temp("task-")));
  assert.equal(r.scopeDesign, "fail");
  assert.equal(r.pass, true);
});

test("이전 하네스처럼 수정 대상 표와 검사 스크립트가 없으면 해당 지표를 비운다", () => {
  const { dir, base } = worktree({ withScopeScript: false });
  write(dir, {
    "_workspace/features/post-list/requirements.json": requirements([item("a-001")]),
    "_workspace/features/post-list/DESIGN_REVIEW.md": review("APPROVED"),
  });
  const r = run(dir, base, task(temp("task-")));
  assert.equal(r.targets, null);
  assert.equal(r.scopeDesign, null);
  assert.equal(r.pass, true);
});

test("기능 기록이 생기지 않으면 실패한다", () => {
  const { dir, base } = worktree();
  const r = run(dir, base, task(temp("task-")));
  assert.equal(r.feature, null);
  assert.equal(r.pass, false);
  assert.deepEqual(r.failures, ["기능 기록 없음"]);
});

test("codex --json 로그에서 토큰 사용량을 더한다", () => {
  const { dir, base } = worktree();
  const log = join(temp("log-"), "codex.jsonl");
  writeFileSync(
    log,
    [
      { type: "thread.started" },
      { type: "turn.completed", usage: { input_tokens: 100, cached_input_tokens: 40, output_tokens: 10 } },
      { type: "turn.completed", usage: { input_tokens: 50, output_tokens: 5 } },
    ]
      .map((e) => JSON.stringify(e))
      .join("\n") + "\nnot json\n",
  );
  const r = run(dir, base, task(temp("task-")), "--log", log, "--seconds", "321");
  assert.deepEqual(r.tokens, { input: 150, cachedInput: 40, output: 15 });
  assert.equal(r.seconds, 321);
});
