import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../", import.meta.url));
const context = (...args) => execFileSync(process.execPath, [".agents/scripts/single-layer-context.mjs", ...args], { cwd: root, encoding: "utf8" });
const read = path => readFileSync(root + path, "utf8");

test("작업자는 공통 분류 전체와 검증·독립 검토 절만 읽고 UI 테스트 규칙은 필요할 때 더한다", () => {
  const common = context("work");
  assert.ok(common.includes(read(".agents/CHANGE_CLASSIFICATION.md").trim()));
  assert.match(common, /검증 근거 재사용/);
  assert.match(common, /fork_turns: "none"/);
  assert.doesNotMatch(common, /### 풀스택 역할별 입력|화면 통합 테스트 작성/);
  const ui = context("work", "frontend-ui");
  assert.match(ui, /화면 통합 테스트 작성/);
  assert.match(ui, /레드로 인정하는 실패/);
  assert.match(ui, /기존 테스트/);
  assert.doesNotMatch(ui, /## 6. 실연동 E2E/);
});

test("독립 검토는 재분류·냄새·판정과 해당 모듈 기준을 유지하고 다른 절의 위치도 알린다", () => {
  const review = context("review", "frontend-ui");
  for (const rule of ["Critical", "재분류", "냄새 목록", "TaskResult", "가독성과 재사용", "화면과 컴포넌트", "테스트와 검증", "상태와 API"])
    assert.ok(review.includes(rule), rule);
  assert.doesNotMatch(review, /## 군더더기 정리|## 흔한 수정 방법|## 상태와 API/);
  const before = ["frontend/AGENTS.md", ".agents/CODE_SMELLS.md", ".agents/skills/single-layer-change/SKILL.md"].map(read).join("");
  assert.ok(Buffer.byteLength(review) < Buffer.byteLength(before));
});
