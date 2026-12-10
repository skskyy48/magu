// check-scope.mjs 테스트. 실행: node --test .agents/scripts/
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";

const script = join(dirname(fileURLToPath(import.meta.url)), "check-scope.mjs");
const repos = [];
after(() => repos.forEach((dir) => rmSync(dir, { recursive: true, force: true })));

const git = (dir, ...a) => spawnSync("git", a, { cwd: dir, encoding: "utf8" });
const write = (dir, files) => {
  for (const [path, body] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), body);
  }
};
const commit = (dir) => {
  git(dir, "add", "-A");
  git(dir, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "c");
  return git(dir, "rev-parse", "HEAD").stdout.trim();
};

const actions = "export function RoundActions() {\n  return null;\n}\n";
const service = "public class PreviewRoundService {\n  public Round start(Long id) { return null; }\n}\n";
const review = (rows, base = "") =>
  `# 설계 검토\n\n상태: APPROVED\n${base && `base_rev: \`${base}\`\n`}\n## 수정 대상\n\n| 요구사항 ID | 파일#심볼 | 구분 | 이유 |\n|---|---|---|---|\n${rows
    .map((r) => `| ${r.join(" | ")} |`)
    .join("\n")}\n\n## 검증 책임\n\n| 요구사항 ID | 동작 | 계층 |\n|---|---|---|\n| a-001 | 다시 시작 | MSW E2E |\n`;

function repo() {
  const dir = mkdtempSync(join(tmpdir(), "check-scope-"));
  repos.push(dir);
  git(dir, "init", "-q");
  write(dir, { "web/actions.tsx": actions, "api/PreviewRoundService.java": service, "web/other.ts": "export const x = 1;\n" });
  return { dir, base: commit(dir) };
}

const run = (dir, ...a) => {
  const r = spawnSync(process.execPath, [script, "a", "--root", dir, ...a], { encoding: "utf8" });
  return { code: r.status, out: r.stdout + r.stderr };
};
const rows = [
  ["a-001", "`web/actions.tsx#RoundActions`", "기존", "-"],
  ["a-002", "`api/PreviewRoundService.java#start`", "기존", "-"],
  ["a-001", "`web/restart.spec.ts`", "신규", "테스트"],
];

test("설계 모드: 기존 심볼이 있고 신규에 이유가 있으면 통과한다", () => {
  const { dir } = repo();
  write(dir, { "_workspace/features/a/DESIGN_REVIEW.md": review(rows) });
  const r = run(dir, "--design");
  assert.equal(r.code, 0, r.out);
});

test("설계 모드: 기존 심볼을 찾지 못하면 실패한다", () => {
  const { dir } = repo();
  write(dir, { "_workspace/features/a/DESIGN_REVIEW.md": review([["a-001", "`web/actions.tsx#useRoundRestart`", "기존", "-"]]) });
  const r = run(dir, "--design");
  assert.equal(r.code, 1);
  assert.match(r.out, /useRoundRestart: 기존 심볼을 찾지 못함/);
});

test("설계 모드: 이유 없는 신규와 이미 있는 심볼의 신규는 실패한다", () => {
  const { dir } = repo();
  write(dir, {
    "_workspace/features/a/DESIGN_REVIEW.md": review([
      ["a-001", "`web/dialog.tsx#RestartDialog`", "신규", "-"],
      ["a-001", "`web/actions.tsx#RoundActions`", "신규", "새로 만듦"],
    ]),
  });
  const r = run(dir, "--design");
  assert.equal(r.code, 1);
  assert.match(r.out, /dialog\.tsx: 신규 행에 이유가 없음/);
  assert.match(r.out, /RoundActions: 이미 있음/);
});

test("diff 모드: 표 안의 파일만 바뀌면 통과한다", () => {
  const { dir, base } = repo();
  write(dir, {
    "_workspace/features/a/DESIGN_REVIEW.md": review(rows, base),
    "web/actions.tsx": actions + "// 다시 시작\n",
    "web/restart.spec.ts": "export const helper = 1;\n",
    ".codex/agents/x.toml": "",
  });
  commit(dir);
  const r = run(dir);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /경고 0건/);
});

test("diff 모드: 사유 없는 표 밖 파일은 실패하고 사유가 있으면 경고로 바뀐다", () => {
  const { dir, base } = repo();
  write(dir, {
    "_workspace/features/a/DESIGN_REVIEW.md": review(rows, base),
    "web/other.ts": "export const x = 2;\n",
  });
  commit(dir);
  let r = run(dir);
  assert.equal(r.code, 1);
  assert.match(r.out, /표 밖 변경: web\/other\.ts/);

  write(dir, { "_workspace/features/a/BOUNDARY_REVIEW.md": "## 범위 밖 변경\n\n| 파일 | 이유 |\n|---|---|\n| `web/other.ts` | 공용 상수 값 수정 |\n" });
  commit(dir);
  r = run(dir);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /표 밖 변경\(사유 있음\): web\/other\.ts/);
});

test("diff 모드: 표에 없는 새 공개 심볼과 생기지 않은 신규를 경고한다", () => {
  const { dir, base } = repo();
  write(dir, {
    "_workspace/features/a/DESIGN_REVIEW.md": review([...rows, ["a-001", "`web/dialog.tsx#RestartDialog`", "신규", "GameDialog는 확인 버튼 하나만 지원"]], base),
    "web/dialog.tsx": "export function RestartDialog() {}\nexport const useDialogState = () => null;\n",
    "web/actions.tsx": actions + "export function useRoundRestart() {}\n",
    "api/PreviewRoundService.java": service.replace("}\n}", "}\n  public Round restart(Long id) { return null; }\n}"),
  });
  commit(dir);
  const r = run(dir);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /새 공개 심볼 web\/actions\.tsx: useRoundRestart$/m);
  assert.match(r.out, /새 공개 심볼 api\/PreviewRoundService\.java: restart$/m);
  assert.match(r.out, /신규 파일이 생기지 않음: web\/restart\.spec\.ts/);
  assert.match(r.out, /새 공개 심볼 web\/dialog\.tsx: useDialogState$/m);
  assert.doesNotMatch(r.out, /RestartDialog/);
  assert.doesNotMatch(r.out, /RoundActions|: start\b/);
});

test("diff 모드: 파일 단위로 승인한 파일과 스타일 파일의 새 export는 경고하지 않고, 나머지는 파일별로 묶는다", () => {
  const { dir, base } = repo();
  write(dir, {
    "_workspace/features/a/DESIGN_REVIEW.md": review(
      [...rows, ["a-001", "`web/history.ts`", "신규", "기록 모델"], ["a-001", "`web/actions.css.ts#button`", "기존", "-"]],
      base,
    ),
    "web/history.ts": "export type History = {};\nexport function toHistory() {}\n",
    "web/actions.css.ts": "export const button = style({});\nexport const dialog = style({});\n",
    "web/actions.tsx": actions + "export function useRoundRestart() {}\nexport const restartLabel = '다시하기';\n",
  });
  commit(dir);
  const r = run(dir);
  assert.equal(r.code, 0, r.out);
  assert.doesNotMatch(r.out, /web\/history\.ts|web\/actions\.css\.ts/);
  assert.match(r.out, /^경고: 표에 없는 새 공개 심볼 web\/actions\.tsx: useRoundRestart, restartLabel$/m);
  assert.match(r.out, /경고 2건/); // 묶인 새 심볼 1건 + 생기지 않은 신규 테스트 파일 1건
});

test("diff 모드: base_rev가 없으면 실패한다", () => {
  const { dir } = repo();
  write(dir, { "_workspace/features/a/DESIGN_REVIEW.md": review(rows) });
  const r = run(dir);
  assert.equal(r.code, 1);
  assert.match(r.out, /base_rev가 없음/);
});

// 실제 프로젝트 회고에서: 테스트·픽스처·설정·export·승인 계약·리뷰 보고서가 범위 밖 표를 채워 실제 범위 밖 변경을 묻었다.
test("diff 모드: 기능과 함께 바뀌는 동반 파일은 표 밖 변경으로 세지 않고 개수만 알린다", () => {
  const { dir, base } = repo();
  write(dir, {
    "_workspace/features/a/DESIGN_REVIEW.md": review(rows, base),
    "_workspace/features/a/API.openapi.yaml": "openapi: 3.1.0\n",
    "frontend/tests/e2e/restart.spec.ts": "test\n",
    "backend/src/test/java/a/RoundFixture.java": "class RoundFixture {}\n",
    "backend/src/test/resources/db/fixtures/a.sql": "select 1;\n",
    "frontend/playwright.config.ts": "export default {};\n",
    "frontend/playwright.storybook.config.ts": "export default {};\n",
    "frontend/src/shared/api/index.ts": "export * from './a';\n",
    "contracts/openapi.yaml": "openapi: 3.1.0\n",
    "_workspace/reviews/a-r1/REVIEW_REPORT.md": "# 리뷰\n",
  });
  commit(dir);
  const r = run(dir);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /동반 파일 8개는 표 대조에서 뺐다/);
});

test("diff 모드: 승인 계약이 없는 기능의 contracts 변경은 표 밖 변경이다", () => {
  const { dir, base } = repo();
  write(dir, { "_workspace/features/a/DESIGN_REVIEW.md": review(rows, base), "contracts/openapi.yaml": "openapi: 3.1.0\n" });
  commit(dir);
  const r = run(dir);
  assert.equal(r.code, 1);
  assert.match(r.out, /표 밖 변경: contracts\/openapi\.yaml/);
});

// 실제 프로젝트 회고에서: 범위 기본값 규칙이 있는데도 설계자가 요구사항 밖 재시도·복구 경로를 넣어 반려됐다.
test("설계 모드: 요구사항 ID 없이 재시도·복구·오프라인·동시성을 다루는 설계 줄을 경고한다", () => {
  const { dir } = repo();
  write(dir, {
    "_workspace/features/a/DESIGN_REVIEW.md": review(rows),
    "_workspace/features/a/UI.md":
      "# UI\n\n- 실패하면 3초 뒤 자동으로 재시도한다.\n- a-002: 재시도 버튼은 기존 오류 화면의 것을 쓴다.\n- 새 재시도 경로는 넣지 않는다.\n",
    "_workspace/features/a/DB.md": "# DB\n\n롤백된 턴의 사용량을 넣는 복구 경로를 둔다.\n\n## 적용·검증·복구\n\n- 적용이 실패하면 롤백 뒤 복구한다.\n",
  });
  const r = run(dir, "--design");
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /경고: 요구사항 ID 없는 재시도·복구 설계 UI\.md:3/);
  assert.match(r.out, /경고: 요구사항 ID 없는 재시도·복구 설계 DB\.md:3/);
  assert.doesNotMatch(r.out, /UI\.md:[45]/);
});
