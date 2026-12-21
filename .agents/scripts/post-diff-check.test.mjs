import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

function fixture(t) {
  const cwd = mkdtempSync(join(tmpdir(), "hook-test-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const git = (...args) => execFileSync("git", args, { cwd });
  const write = (path, text = "") => {
    mkdirSync(dirname(join(cwd, path)), { recursive: true });
    writeFileSync(join(cwd, path), text, { mode: 0o755 });
  };
  git("init", "-q", "-b", "main");
  const hook = ".agents/hooks/post-diff-check.mjs";
  write(hook);
  copyFileSync(new URL("../hooks/post-diff-check.mjs", import.meta.url), join(cwd, hook));
  write(".gitignore", "node_modules\nbackend/.gradle/\nbackend/build/\n");
  write(".agents/scripts/gradle-test.py");
  copyFileSync(new URL("gradle-test.py", import.meta.url), join(cwd, ".agents/scripts/gradle-test.py"));
  for (const name of ["sync-agents", "check-records", "check-traceability", "check-doc-paths"])
    write(".agents/scripts/" + name + ".mjs", 'console.log("verbose success")');
  write(".agents/scripts/check.test.mjs");
  write(".agents/evals/grade.test.mjs");
  for (const app of ["frontend", "admin"]) {
    write(app + "/package.json", "{}");
    for (const entry of ["typescript/bin/tsc", "eslint/bin/eslint.js", "next/dist/bin/next"])
      write(app + "/node_modules/" + entry);
  }
  for (const entry of ["knip/bin/knip.js", "jscpd/run-jscpd.js", "vitest/vitest.mjs"])
    write("frontend/node_modules/" + entry);
  write("backend/gradlew", `#!/bin/sh
mkdir -p build/reports/jacoco/test build/test-results/test
echo '<report/>' > build/reports/jacoco/test/jacocoTestReport.xml
echo '<testsuite/>' > build/test-results/test/TEST-a.xml
`);
  write("frontend/src/기존 화면.ts");
  write("backend/src/old.java");
  const commit = () => {
    git("add", ".");
    git("-c", "user.email=test@example.org", "-c", "user.name=Test", "commit", "-qm", "fixture");
  };
  commit();
  git("checkout", "-qb", "task");
  const run = (args = [], command = "git diff --check HEAD", dir = cwd) => {
    const out = execFileSync(process.execPath, [hook, ...args], {
      cwd, input: JSON.stringify({ cwd: dir, tool_input: { command } }), encoding: "utf8",
      env: { ...process.env, NODE_TEST_CONTEXT: undefined },
    });
    return out && JSON.parse(out).hookSpecificOutput.additionalContext;
  };
  return { cwd, git, write, commit, run };
}

test("완료 훅은 성공 출력을 묶고 경고·실패·미실행을 구분한다", (t) => {
  const { cwd, write, run } = fixture(t);
  write(".agents/scripts/check-records.mjs", 'console.log("경고: old: 기준 파일 예외 (tdd)"); console.warn("경고 1건")');
  write(".agents/scripts/check-doc-paths.mjs", 'console.error("원인"); process.exitCode = 1');
  rmSync(join(cwd, "frontend/node_modules/typescript/bin/tsc"));
  const output = run(["--full"]);
  assert.match(output, /13개 중 11개 통과/);
  assert.match(output, /경고 1건/);
  assert.match(output, /기준 파일 예외 1건/);
  assert.match(output, /tsc 미실행/);
  assert.match(output, /문서 경로 실패\n원인/);
  assert.doesNotMatch(output, /verbose success/);
});

test("문서·기록 변경은 공통 검사만, 하네스 변경은 스크립트 테스트까지 실행한다", t => {
  const { write, run } = fixture(t);
  write("docs/guide.md");
  write("_workspace/features/a/DESIGN.md");
  assert.match(run(), /4개 중 4개 통과/);
  write(".agents/scripts/check.test.mjs", 'throw Error("스크립트 결함")');
  assert.match(run(), /5개 중 4개 통과[\s\S]*하네스 테스트 실패/);
});

test("이미 커밋한 변경, 이동 전후, 스테이징, 삭제와 추적하지 않는 파일을 합친다", t => {
  const { cwd, git, write, commit, run } = fixture(t);
  write("admin/src/view.ts");
  commit();
  assert.match(run(), /6개 중 6개 통과[\s\S]*admin.*test:e2e/);
  rmSync(join(cwd, "backend/src/old.java"));
  assert.match(run(), /7개 중 7개 통과/);
  renameSync(join(cwd, "frontend/src/기존 화면.ts"), join(cwd, "admin/src/new.ts"));
  git("add", "frontend", "admin");
  assert.match(run(), /12개 중 12개 통과/);
  write(".codex/agents/new.toml");
  assert.match(run(), /13개 중 13개 통과/);
});

test("프런트 변경의 단위 테스트 실패는 전체 검사와 같고 재실행해도 이전 성공으로 가리지 않는다", t => {
  const { write, run } = fixture(t);
  write("frontend/tests/unit/new.test.ts");
  assert.match(run(), /9개 중 9개 통과[\s\S]*frontend.*test:e2e/);
  write("frontend/node_modules/vitest/vitest.mjs", 'console.error("단언 실패");process.exitCode=1');
  for (const args of [[], ["--full"]]) assert.match(run(args), /Vitest 실패\n단언 실패/);
});

test("백엔드 이관은 서버 테스트를 실행하고 실패를 보고한다", t => {
  const { write, run } = fixture(t);
  write("backend/src/main/resources/db/migration/V1__test.sql");
  write("backend/gradlew", '#!/bin/sh\necho "$@" >&2\nexit 1\n');
  assert.match(run(), /5개 중 4개 통과[\s\S]*백엔드 테스트 실패\ntest --rerun/);
});

test("공유 입력·설정·의존성·미분류·기준 불명·빈 변경은 전체 검사로 돌린다", t => {
  const { cwd, git, write, run } = fixture(t);
  assert.match(run(), /13개 중 13개 통과/);
  for (const path of ["contracts/openapi.yaml", "shared/config/settings.json", ".github/workflows/ci.yml",
    "pnpm-workspace.yaml", "other/new.txt"]) {
    write(path);
    assert.match(run(), /13개 중 13개 통과/, path);
    rmSync(join(cwd, path));
  }
  git("branch", "-D", "main");
  write("docs/guide.md");
  assert.match(run(), /13개 중 13개 통과/);
});

test("다른 저장소나 완료 점검 이외의 명령은 무시한다", t => {
  const { run } = fixture(t);
  assert.equal(run([], "git diff --stat"), "");
  assert.equal(run([], "git diff --check HEAD", tmpdir()), "");
});

test("다른 영역이 직접 읽는 약관·예시·기능별 API 계약도 소비자를 검사한다", t => {
  const { write, run, cwd } = fixture(t);
  write("frontend/content/legal/TERMS_OF_SERVICE.md");
  assert.match(run(), /10개 중 10개 통과.*backend.*frontend/);
  for (const path of ["docs/examples/sample-response.json", "_workspace/features/a/API.openapi.yaml"]) {
    write(path);
    assert.match(run(), /13개 중 13개 통과/, path);
    rmSync(join(cwd, path));
  }
});

test("앱별 라우트 타입 생성이 실패하면 tsc만으로 통과하지 않는다", t => {
  const { write, run } = fixture(t);
  write("admin/src/app/page.tsx");
  write("admin/node_modules/next/dist/bin/next", 'console.error(process.argv[2]);process.exitCode=1');
  assert.match(run(), /6개 중 5개 통과[\s\S]*관리자 tsc 실패\ntypegen/);
});

test("앱을 만들기 전 템플릿은 전체 검사에서도 공통 검사와 하네스만 실행한다", t => {
  const { cwd, write, run } = fixture(t);
  for (const area of ["frontend", "backend", "admin"]) {
    rmSync(join(cwd, area), { recursive: true });
    write(area + "/AGENTS.md");
  }
  assert.match(run(["--full"]), /5개 중 5개 통과/);
  write("frontend/package.json", "{}");
  assert.match(run(["--full"]), /10개 중 5개 통과[\s\S]*미실행/);
});
