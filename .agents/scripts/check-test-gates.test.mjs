// check-test-gates.mjs 테스트. 실행: node --test .agents/scripts/
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";

const script = join(dirname(fileURLToPath(import.meta.url)), "check-test-gates.mjs");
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

const spec = `import { expect, test } from "@playwright/test";

test("[a-001] 지점을 열면 대사를 보여 준다", async ({ page }) => {
  await page.goto("/play");
  await expect(page.getByText("대사")).toBeVisible();
  await expect(page.getByRole("button")).toBeEnabled();
});

test("[a-002] 오류면 다시 시도 버튼을 보여 준다", async ({ page }) => {
  await expect(page.getByRole("button", { name: "다시 시도" })).toBeVisible();
});
`;
const javaTest = `class RoundServiceTest {
  @Test
  @DisplayName("[a-003] 끝난 라운드는 다시 시작할 수 없다")
  void rejectsFinishedRound() {
    assertThat(service.start(1L)).isNull();
  }

  @Test
  void startsRound() {
    assertThat(service.start(2L)).isNotNull();
  }
}
`;

function repo(extra = {}) {
  const dir = mkdtempSync(join(tmpdir(), "check-test-gates-"));
  repos.push(dir);
  git(dir, "init", "-q");
  write(dir, {
    "frontend/tests/e2e/play.spec.ts": spec,
    "backend/src/test/java/RoundServiceTest.java": javaTest,
    "frontend/src/play.ts": "export const play = () => 1;\n",
    "frontend/playwright.config.ts": "export default {\n  retries: 0,\n  testDir: \"tests/e2e\",\n};\n",
    ...extra,
  });
  return { dir, base: commit(dir) };
}

const run = (dir, ...a) => {
  const r = spawnSync(process.execPath, [script, "--root", dir, ...a], { encoding: "utf8" });
  return { code: r.status, out: r.stdout + r.stderr };
};

test("테스트와 구현을 함께 늘린 변경은 표시하지 않는다", () => {
  const { dir, base } = repo();
  write(dir, {
    "frontend/tests/e2e/play.spec.ts": `${spec}\ntest("[a-004] 새 동작", async ({ page }) => {\n  await expect(page).toHaveURL("/play");\n});\n`,
    "frontend/src/play.ts": "export const play = () => 2;\n",
  });
  const r = run(dir, "--base", base, "--head", commit(dir));
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /테스트 약화 검사: 표시 0건/);
});

test("지운 테스트를 위치와 제목으로 표시한다", () => {
  const { dir, base } = repo();
  write(dir, { "frontend/tests/e2e/play.spec.ts": spec.split("\ntest(\"[a-002]")[0] + "\n" });
  const r = run(dir, "--base", base, "--head", commit(dir));
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /\| 테스트 삭제 \| frontend\/tests\/e2e\/play\.spec\.ts:9 \(base\) \| .*\[a-002\]/);
  assert.match(r.out, /표시 \d+건 \(.*테스트 삭제 1/);
});

test("제목을 유지한 채 옮긴 테스트는 삭제로 보지 않는다", () => {
  const { dir, base } = repo();
  const [head, second] = spec.split("\ntest(\"[a-002]");
  write(dir, {
    "frontend/tests/e2e/play.spec.ts": head + "\n",
    "frontend/tests/e2e/retry.spec.ts": `import { expect, test } from "@playwright/test";\n\ntest("[a-002]${second}`,
  });
  const r = run(dir, "--base", base, "--head", commit(dir));
  assert.doesNotMatch(r.out, /테스트 삭제/, r.out);
});

test("Java 테스트 메서드 삭제와 테스트 파일 삭제를 표시한다", () => {
  const { dir, base } = repo({ "frontend/tests/unit/score.test.ts": "import { it, expect } from \"vitest\";\nit(\"점수\", () => expect(1).toBe(1));\n" });
  write(dir, { "backend/src/test/java/RoundServiceTest.java": javaTest.replace(/\n  @Test\n  void startsRound[\s\S]*?\n  }\n/, "\n") });
  unlinkSync(join(dir, "frontend/tests/unit/score.test.ts"));
  const r = run(dir, "--base", base, "--head", commit(dir));
  assert.match(r.out, /\| 테스트 삭제 \| backend\/src\/test\/java\/RoundServiceTest\.java:\d+ \(base\) \| .*startsRound/);
  assert.match(r.out, /\| 테스트 삭제 \| frontend\/tests\/unit\/score\.test\.ts \| 테스트 파일 삭제/);
});

test("skip·only·fixme와 @Disabled 추가를 표시한다", () => {
  const { dir, base } = repo();
  write(dir, {
    "frontend/tests/e2e/play.spec.ts": spec.replace('test("[a-001]', 'test.skip("[a-001]').replace('test("[a-002]', 'test.only("[a-002]'),
    "backend/src/test/java/RoundServiceTest.java": javaTest.replace("  @Test\n  void startsRound", "  @Test\n  @Disabled\n  void startsRound"),
  });
  const r = run(dir, "--base", base, "--head", commit(dir));
  assert.match(r.out, /\| 건너뛰기 \| frontend\/tests\/e2e\/play\.spec\.ts:3 \| .*test\.skip/);
  assert.match(r.out, /\| 건너뛰기 \| frontend\/tests\/e2e\/play\.spec\.ts:9 \| .*test\.only/);
  assert.match(r.out, /\| 건너뛰기 \| backend\/src\/test\/java\/RoundServiceTest\.java:9 \| .*@Disabled/);
  assert.doesNotMatch(r.out, /테스트 삭제/);
});

test("테스트 파일의 단언이 줄면 삭제·추가 수와 함께 표시한다", () => {
  const { dir, base } = repo();
  write(dir, { "frontend/tests/e2e/play.spec.ts": spec.replace('  await expect(page.getByRole("button")).toBeEnabled();\n', "") });
  const r = run(dir, "--base", base, "--head", commit(dir));
  assert.match(r.out, /\| 단언 감소 \| frontend\/tests\/e2e\/play\.spec\.ts:6 \(base\) \| 단언 삭제 1, 추가 0/);
});

test("린트·타입·커버리지 억제 주석 추가를 표시한다", () => {
  const { dir, base } = repo();
  write(dir, { "frontend/src/play.ts": "// eslint-disable-next-line no-console\nexport const play = () => 1;\n// @ts-expect-error 임시\nexport const x: number = \"a\";\n" });
  const r = run(dir, "--base", base, "--head", commit(dir));
  assert.match(r.out, /\| 검사 억제 \| frontend\/src\/play\.ts:1 \| .*eslint-disable/);
  assert.match(r.out, /\| 검사 억제 \| frontend\/src\/play\.ts:3 \| .*@ts-expect-error/);
});

test("검사 설정에서 줄을 지우거나 바꾸면 표시한다", () => {
  const { dir, base } = repo();
  write(dir, { "frontend/playwright.config.ts": "export default {\n  retries: 3,\n  testDir: \"tests/e2e\",\n};\n" });
  const r = run(dir, "--base", base, "--head", commit(dir));
  assert.match(r.out, /\| 검사 설정 \| frontend\/playwright\.config\.ts:2 \(base\) \| 삭제 1줄, 추가 1줄/);
});

test("린트 크기 기준선을 올리면 검사 설정으로 표시한다", () => {
  const { dir } = repo();
  write(dir, { "frontend/eslint-baseline.json": "{\n  \"src/a.tsx\": { \"complexity\": 22 }\n}\n" });
  const base = commit(dir);
  write(dir, { "frontend/eslint-baseline.json": "{\n  \"src/a.tsx\": { \"complexity\": 30 }\n}\n" });
  const r = run(dir, "--base", base, "--head", commit(dir));
  assert.match(r.out, /\| 검사 설정 \| frontend\/eslint-baseline\.json:2 \(base\) \| 삭제 1줄, 추가 1줄/);
});

test("중복 코드 상한을 올리면 검사 설정으로 표시한다", () => {
  const { dir } = repo();
  write(dir, { "frontend/.jscpd.json": "{\n  \"threshold\": 1.5\n}\n" });
  const base = commit(dir);
  write(dir, { "frontend/.jscpd.json": "{\n  \"threshold\": 5\n}\n" });
  const r = run(dir, "--base", base, "--head", commit(dir));
  assert.match(r.out, /\| 검사 설정 \| frontend\/\.jscpd\.json:2 \(base\) \| 삭제 1줄, 추가 1줄/);
});

test("--head가 없으면 작업 트리를 기준과 비교한다", () => {
  const { dir, base } = repo();
  write(dir, { "frontend/tests/e2e/play.spec.ts": spec.replace('test("[a-001]', 'test.skip("[a-001]') });
  const r = run(dir, "--base", base);
  assert.match(r.out, /\| 건너뛰기 \| frontend\/tests\/e2e\/play\.spec\.ts:3 \|/);
});

test("작업 트리 비교는 추적하지 않는 새 파일도 본다", () => {
  const { dir, base } = repo();
  write(dir, { "frontend/tests/e2e/new.spec.ts": 'import { test } from "@playwright/test";\n\ntest.only("새 테스트", async () => {});\n' });
  const r = run(dir, "--base", base);
  assert.match(r.out, /\| 건너뛰기 \| frontend\/tests\/e2e\/new\.spec\.ts:3 \|/);
});

test("기준 리비전이 없으면 사용법을 알리고 종료 코드 2를 돌려준다", () => {
  const { dir } = repo();
  const r = run(dir);
  assert.equal(r.code, 2);
  assert.match(r.out, /사용:/);
});
