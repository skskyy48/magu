import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, cpSync, mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const scripts = dirname(fileURLToPath(import.meta.url));
const full = ["code-reviewer", "design-reviewer", "security-auditor", "static-analyzer"];
function fixture(t, combined = true, setup = () => {}, risks = []) {
  const root = mkdtempSync(join(tmpdir(), "phase4-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const dir = "_workspace/features/news/";
  function write(path, text) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
  const commit = name => {
    git("add", "-A");
    git("-c", "user.name=test", "-c", "user.email=test@example.org", "commit", "-qm", name);
    return git("rev-parse", "HEAD");
  };
  git("init", "-q");
  write("docs/PRD.md", "# PRD\n#### AC-001-01. 뉴스\n- Then: 목록 표시");
  write("task.json", '{"id":"news"}');
  cpSync(scripts, join(root, ".agents/scripts"), { recursive: true });
  write(".gitignore", "frontend/coverage/\nbackend/build/\nbackend/.gradle/\n");
  setup(write, root);
  const base = commit("base");
  const roles = ["frontend-impl", "boundary-verifier", ...(combined ? [] : ["feature-pm", "ui-designer", "test-suite", ...full])];
  const req = { feature: "news", scope: "읽기", record_version: 2, mode: "Feature", required_roles: roles,
    review: combined ? "combined" : "full", api: "existing", risks, out_of_scope: [],
    items: [{ id: "news-001", description: "뉴스", category: "UI", source: "뉴스 목록", ac_ids: ["AC-001-01"], test_steps: ["방문"], Passes: false }] };
  const save = () => write(dir + "requirements.json", JSON.stringify(req));
  save();
  const design = `상태: APPROVED
contract_rev: c1
base_rev: ${base}
승인 근거: 사용자 결정 1
설계 담당: ${combined ? "leader" : "ui-designer"}
## 요청 원문
뉴스 목록
## 참고 화면
기존 홈
## 설계 근거
기존 GET을 읽고 홈 카드를 재사용한다.
## 검토 기록
| 회차 | 판정 |
|---|---|
| 1 | CHANGES_REQUESTED |
## 수정 대상
| ID | 파일 | 구분 | 이유 |
|---|---|---|---|
| news-001 | frontend/news.ts | 신규 | 목록 |
## 검증 책임
| ID | 동작 | 계층 |
|---|---|---|
| news-001 | 방문 | E2E |\n`;
  write(dir + "DESIGN.md", design);
  if (!combined) write(dir + "UI.md", "## 참고 화면\n홈");
  const approval = commit("approval");
  const run = (name, ...args) => {
    const result = spawnSync(process.execPath, [join(scripts, name + ".mjs"), "--root", root, ...args], { encoding: "utf8" });
    return { code: result.status, text: result.stdout + result.stderr };
  };
  const records = (...args) => run("check-records", ...(combined ? ["--trial"] : []), ...args);
  const trace = (...args) => run("check-traceability", ...args);
  function integrate() {
    write("frontend/tests/news.spec.ts", "test('[news-001] 방문', () => {});");
    const red = commit("red");
    write("frontend/news.ts", "export const news = 1;");
    const green = commit("green");
    req.items[0].Passes = true;
    save();
    if (!combined) write("_workspace/reviews/news-1/REVIEW_REPORT.md", full.join(", ") + " 승인");
    const report = `approval_rev: ${approval}
implementation_rev: ${green}
contract_rev: c1
## 요구사항별 결과
| ID | 판정 | 근거 |
|---|---|---|
| news-001 | 통과 | E2E 테스트 FIX 1회 |
## TDD 기록
| ID | 테스트 | 레드 | 그린 |
|---|---|---|---|
| news-001 | 방문 | ${red} 단언 실패 | ${green} 통과 |
## 필수 검사
| 영역 | 명령 | 구현 커밋 | 판정 | 근거 |
|---|---|---|---|---|
| frontend | pnpm test:coverage | ${green} | PASS | ${"a".repeat(64)} |
| backend | ./gradlew test --rerun --no-build-cache | ${green} | PASS | ${"b".repeat(64)} |
## 역할별 결과
| 역할 | 판정 | 근거 |
|---|---|---|
${roles.map(r => "| " + r + " | PASS | 검증 기록 " + r + " 1 |").join("\n")}
## 경계 검증
redo_count: 0
| 회차 | 판정 |
|---|---|
| 1 | FIX |
| 2 | PASS |
## 실연동
실서버: PASS
근거: GET /news 200 · 목록 확인
## 코드 리뷰
${combined ? "변경 함수: news\n호출자: Home\n테스트 약화: 삭제 없음\n코드 판정: PASS" : "[리뷰](../../reviews/news-1/REVIEW_REPORT.md)"}
## 수정 범위와 커버리지
1/1줄 (100%)
테스트 약화: 없음
## 미해결
없음
## 교훈
없음. 기존 검사로 확인했다.\n`;
    write(dir + "INTEGRATION_REPORT.md", report);
    return report;
  }
  return { root, dir, write, req, save, base, approval, design, run, records, trace, integrate, commit };
}
function pass(r) { assert.equal(r.code, 0, r.text); }
function fail(r, message) { assert.equal(r.code, 1, r.text); assert.match(r.text, message); }

test("통합 기록의 필수 리뷰와 겸임 근거를 검사하고 시험 밖에서는 전체 리뷰를 유지한다", t => {
  const f = fixture(t);
  const report = f.integrate();
  pass(f.records());
  fail(f.run("check-records"), /시험/);
  for (const part of ["## 코드 리뷰", "호출자: Home", "## TDD 기록", "## 실연동", "approval_rev:", "## 역할별 결과", "## 교훈"]) {
    f.write(f.dir + "INTEGRATION_REPORT.md", report.replace(part, ""));
    fail(f.records(), /리뷰|호출자|TDD|실연동|승인|역할|교훈/);
  }
});

test("설계 단계는 통합 보고서 없이 원문, 범위, 겸임 설계와 채점 결과를 확인한다", t => {
  const f = fixture(t);
  pass(f.trace("--brief", "news"));
  pass(f.records("--stage", "design", "--slug", "news"));
  pass(f.run("check-scope", "news", "--design", "--roles"));
  const grade = JSON.parse(f.run("../evals/grade", "--worktree", f.root, "--task", join(f.root, "task.json"), "--base", f.base).text);
  assert.equal(grade.status, "APPROVED");
  assert.ok(grade.designLines > 0 && grade.pass && grade.scopeDesign === "pass");
  for (const field of ["설계 담당:", "## 설계 근거", "## 검증 책임"]) {
    f.write(f.dir + "DESIGN.md", f.design.replace(field, ""));
    fail(f.run("check-scope", "news", "--design", "--roles"), /설계|검증/);
  }
  f.write(f.dir + "DESIGN.md", f.design.replace("뉴스 목록", "변경"));
  fail(f.trace("--brief", "news"), /source/);
});

test("결과 표만 읽고 다른 표 순서와 무관하게 중복·누락·잘못된 판정과 Passes 불일치를 거부한다", t => {
  const f = fixture(t);
  const report = f.integrate();
  pass(f.trace());
  const row = "| news-001 | 통과 | E2E 테스트 FIX 1회 |";
  for (const replacement of ["| news-001 | 실패 | x |\n" + row, "", "| news-001 | PASS | x |", "| news-001 | 실패 | x |"]) {
    f.write(f.dir + "INTEGRATION_REPORT.md", report.replace(row, replacement));
    fail(f.trace(), /판정|중복/);
    fail(f.records(), /판정|중복/);
  }
});

test("승인 커밋과 설계·요구사항·별도 명세를 대조하고 필수 설계자와 전체 리뷰를 유지한다", t => {
  const f = fixture(t, false);
  f.integrate();
  pass(f.records());
  pass(f.run("check-scope", "news", "--roles"));
  f.write(f.dir + "UI.md", "## 참고 화면\n변경");
  fail(f.records(), /승인/);
  f.write(f.dir + "UI.md", "## 참고 화면\n홈");
  f.req.scope = "바뀜"; f.save();
  fail(f.records(), /승인/);
  f.req.scope = "읽기"; f.save();
  f.write(f.dir + "DESIGN.md", f.design + "수정");
  fail(f.records(), /승인/);
  f.write(f.dir + "DESIGN.md", f.design);
  f.write("_workspace/reviews/news-1/REVIEW_REPORT.md", "code-reviewer");
  fail(f.records(), /security-auditor/);
  f.req.api = "changed"; f.save();
  fail(f.run("check-scope", "news", "--roles"), /api-designer/);
});

test("새 폴더 버전 누락·미지원, 기록 삭제, 최종 Feature 누락을 잡는다", t => {
  const f = fixture(t);
  fail(f.records("--mode", "Feature", "--slug", "missing"), /missing/);
  fail(f.records("--mode", "Feature", "--slug", "news"), /INTEGRATION_REPORT/);
  for (const value of [undefined, 3]) {
    f.req.record_version = value; f.save();
    fail(f.records(), /버전/);
    fail(f.trace(), /버전/);
  }
  rmSync(join(f.root, f.dir), { recursive: true });
  fail(f.records("--base", f.approval), /삭제|누락/);
});

test("통계는 설계 반려·경계 FIX·테스트 FIX와 겸임 리뷰를 각각 한 번 센다", t => {
  const f = fixture(t);
  f.integrate();
  const [r] = JSON.parse(f.run("feature-stats", "--json").text);
  assert.deepEqual([r.designChanges, r.boundaryFix, r.testFix, r.review, r.verdicts], [1, 1, 1, true, { pass: 1, total: 1 }]);
});

test("다른 작업의 코드 변경은 이미 승인된 설계 전용 기능에 통합을 요구하지 않는다", t => {
  const f = fixture(t);
  f.write("frontend/other.ts", "unrelated");
  f.commit("other");
  pass(f.records("--base", f.approval));
  f.write("frontend/news.ts", "news");
  f.commit("implementation");
  fail(f.records("--base", f.approval), /INTEGRATION_REPORT/);
});

test("요구사항 단계, 잘못된 기준, 구현 전 승인과 TDD 순서를 분리한다", t => {
  const f = fixture(t);
  f.write(f.dir + "DESIGN.md", "## 요청 원문\n뉴스 목록");
  pass(f.records("--stage", "requirements", "--slug", "news"));
  fail(f.records("--stage", "design", "--slug", "news"), /승인/);
  f.write(f.dir + "DESIGN.md", f.design);
  const report = f.integrate();
  fail(f.records("--base", "bad-ref"), /기준 커밋/);
  const green = report.match(/implementation_rev: (\w+)/)[1];
  f.write(f.dir + "INTEGRATION_REPORT.md", report.replace(/\w+ 단언 실패/, green + " 단언 실패"));
  fail(f.records(), /TDD 커밋 순서/);
  f.write(f.dir + "INTEGRATION_REPORT.md", report.replace("## 역할별 결과", "## 누락"));
  fail(f.trace(), /역할/);
});

test("설계 승인 뒤 실제 변경이 승인 범위를 벗어나면 완료 검사도 차단한다", t => {
  const f = fixture(t);
  f.integrate();
  f.write("backend/src/main/resources/db/migration/V42.sql", "SELECT 1;");
  f.commit("unexpected migration");
  fail(f.records("--mode", "Feature", "--slug", "news"), /후속 변경|구현 후보|db-migrator/);
});

test("새 통합 보고서의 검토, 교훈과 범위 이력이 통계에서 섞이지 않는다", t => {
  const f = fixture(t);
  const text = f.integrate().replace("없음. 기존 검사로 확인했다.", [
    "| 발견 | 반복 | 형태 | 반영 |", "|---|---|---|---|", "| FIX | 아니요 | 없음 | 테스트 FIX 1회 |",
    "## 범위 밖 변경", "| 파일 | 사유 |", "|---|---|", "| foo | FIX |",
  ].join("\n"));
  f.write(f.dir + "INTEGRATION_REPORT.md", text);
  const [r] = JSON.parse(f.run("feature-stats", "--json").text);
  assert.deepEqual([r.testFix, r.boundaryFix, r.lessons, r.outOfTable], [1, 1, 1, 1]);
});

test("일반 전체 리뷰는 기본 세 파일로 통합하고 명세를 배정한 경우에만 추가 파일을 요구한다", t => {
  const f = fixture(t, false);
  f.req.required_roles = f.req.required_roles.filter(role => role !== "ui-designer");
  f.save();
  f.write(f.dir + "DESIGN.md", f.design.replace("ui-designer", "leader"));
  rmSync(join(f.root, f.dir, "UI.md"));
  const approval = f.commit("approved inline design");
  const report = f.integrate().replace(f.approval, approval);
  f.write(f.dir + "INTEGRATION_REPORT.md", report);
  f.write("backend/build/magu-feature-checks.md", report.match(/## 필수 검사[^]*?(?=## 역할별 결과)/)[0]);
  pass(f.records("--mode", "Feature", "--slug", "news", "--base", f.base));
  pass(f.trace());
  f.write(f.dir + "INTEGRATION_REPORT.md", report.replace(/\| security-auditor .*\n/, ""));
  fail(f.records(), /security-auditor/);
  f.write(f.dir + "INTEGRATION_REPORT.md", report.replace(/\[리뷰\].*/, "확인"));
  fail(f.trace(), /리뷰/);
});

test("설계 채점기가 승인 상태만 있는 문서와 필수 검토자 누락을 거부한다", t => {
  const f = fixture(t, false);
  const grade = () => JSON.parse(f.run("../evals/grade", "--v2", "--worktree", f.root, "--task", join(f.root, "task.json"), "--base", f.base).text);
  f.write(f.dir + "DESIGN.md", "상태: APPROVED");
  assert.equal(grade().pass, false);
  f.write(f.dir + "DESIGN.md", f.design);
  f.req.required_roles = f.req.required_roles.filter(role => role !== "security-auditor"); f.save();
  assert.equal(grade().pass, false);
  f.req.required_roles.push("security-auditor"); f.save();
  f.write(f.dir + "DESIGN.md", f.design.replace("뉴스 목록", "인용 불일치"));
  assert.equal(grade().pass, false);
});

test("목만 확인한 실연동과 승인 뒤 뒤바뀐 역할로 통과할 수 없다", t => {
  const f = fixture(t);
  const report = f.integrate();
  f.write(f.dir + "INTEGRATION_REPORT.md", report.replace("실서버: PASS\n근거: GET /news 200 · 목록 확인", "실서버: 미실행\n근거: 목 테스트만 통과"));
  fail(f.records(), /실연동/);
  f.write(f.dir + "INTEGRATION_REPORT.md", report);
  f.req.required_roles.push("security-auditor"); f.save();
  fail(f.records(), /승인 뒤 요구사항 변경/);
});

test("이전 형식 파일명을 붙여 새 기능의 버전 검사를 우회할 수 없다", t => {
  const f = fixture(t);
  delete f.req.record_version; f.save();
  rmSync(join(f.root, f.dir, "DESIGN.md"));
  f.write(f.dir + "DESIGN_REVIEW.md", f.design);
  fail(f.records(), /버전/);
  fail(f.trace(), /버전/);
  fail(f.run("check-scope", "news", "--design"), /버전/);
});

test("통합 후보에서 일부 실행·누락·중복·다른 리비전·결과 없는 필수 검사를 차단한다", t => {
  const f = fixture(t);
  const report = f.integrate();
  const backend = report.match(/^\| backend \|.*$/m)[0];
  for (const changed of ["", backend + "\n" + backend, backend.replace("--rerun --no-build-cache", "--tests UpcomingGameApiTest"),
    backend.replace("--rerun", "-x test"), backend.replace("PASS", "FAIL"), backend.replace("b".repeat(64), "없음"),
    backend.replace(/\b[a-f0-9]{40}\b/, f.approval)]) {
    f.write(f.dir + "INTEGRATION_REPORT.md", report.replace(backend, changed));
    fail(f.records(), /필수 검사/);
  }
  f.write(f.dir + "INTEGRATION_REPORT.md", report.replace("pnpm test:coverage", "pnpm test:unit"));
  fail(f.trace(), /필수 검사/);
  fail(f.records(), /필수 검사/);
  f.write(f.dir + "INTEGRATION_REPORT.md", report);
  pass(f.records());
  fail(f.records("--mode", "Feature", "--slug", "news"), /필수 검사/);
  f.req.items[0].Passes = false;
  f.save();
  f.write(f.dir + "INTEGRATION_REPORT.md", report.replace("통과 | E2E", "일부 확인 | E2E")
    .replace(backend, backend.replace("PASS | " + "b".repeat(64), "미실행 | Docker 중단")));
  pass(f.records("--mode", "Feature", "--slug", "news"));
});

test("전체 실행 결과만 해당 구현의 로컬 통합 근거로 쓰고 실패·후속 변경은 이전 성공을 무효화한다", t => {
  const f = fixture(t, false, (write, root) => {
    write("bin/pnpm", '#!/bin/sh\n[ "$*" = test:coverage ] || exit 2\nmkdir -p coverage\necho "SF:test.ts" > coverage/lcov.info\n');
    write("backend/gradlew", `#!/bin/sh
[ "$*" = 'test --rerun --no-build-cache' ] || exit 2
mkdir -p build/reports/jacoco/test build/test-results/test
echo '<report name="test"/>' > build/reports/jacoco/test/jacocoTestReport.xml
echo '<testsuite tests="1" skipped="0" failures="0" errors="0"/>' > build/test-results/test/TEST-news.xml
`);
    for (const file of ["bin/pnpm", "backend/gradlew"]) chmodSync(join(root, file), 0o755);
  });
  const report = f.integrate();
  const rev = report.match(/implementation_rev: (\w+)/)[1];
  const run = (...args) => spawnSync(process.execPath, [join(scripts, "run-feature-checks.mjs"), rev, ...args], {
    cwd: f.root, encoding: "utf8", env: { ...process.env, PATH: join(f.root, "bin") + ":" + process.env.PATH },
  });
  const check = () => f.records("--mode", "Feature", "--slug", "news");
  assert.notEqual(run("--tests", "UpcomingGameApiTest").status, 0);
  const first = run();
  assert.equal(first.status, 0, first.stderr);
  fail(check(), /필수 검사/);
  f.write(f.dir + "INTEGRATION_REPORT.md", report.replace(/## 필수 검사[^]*?(?=## 역할별 결과)/, first.stdout));
  pass(check());
  f.commit("report");
  assert.equal(run().status, 0);
  pass(check());
  f.write("frontend/new.ts", "untracked");
  assert.notEqual(run().status, 0);
  fail(check(), /후속 변경/);
  rmSync(join(f.root, "frontend/new.ts"));
  f.write("bin/pnpm", "#!/bin/sh\nexit 0\n");
  assert.match(run().stderr, /새 테스트 결과 없음/);
  f.write("bin/pnpm", "#!/bin/sh\nexit 1\n");
  assert.notEqual(run().status, 0);
  fail(check(), /필수 검사/);
  pass(f.records());
});

test("고위험 Feature는 리뷰어 이름만으로 통과하지 않으며 실제 변경 영역과 구현 커밋을 대조한다", async t => {
  const f = fixture(t, false, undefined, ["Critical", "인증"]);
  const report = f.integrate();
  fail(f.records(), /고위험 검사/);
  const { criticalTemplate } = await import("./review-checks.mjs");
  const head_sha = report.match(/implementation_rev: (\w+)/)[1];
  const form = criticalTemplate({ areas: ["frontend"], mode: "commit", head_sha });
  const review = full.join(", ") + "\n" + form.replaceAll("skipped | -", "pass | CI run 31");
  const path = "_workspace/reviews/news-1/REVIEW_REPORT.md";
  f.write(path, review);
  pass(f.records());
  f.write(path, review.replaceAll(head_sha, f.approval));
  fail(f.records(), /고위험 검사/);
});

test("요청 원문으로 초안을 쓰되 설계 승인부터 실제 PRD 수용 기준과 연결한다", t => {
  const f = fixture(t);
  f.req.items[0].ac_ids = [];
  f.save();
  f.write(f.dir + "DESIGN.md", f.design.replace("APPROVED", "PENDING"));
  pass(f.trace("--brief", "news"));
  pass(f.records("--stage", "requirements", "--slug", "news"));
  f.write(f.dir + "DESIGN.md", f.design);
  const check = () => f.records("--stage", "design", "--slug", "news");
  fail(check(), /PRD/);
  fail(f.trace(), /PRD/);
  f.req.items[0].ac_ids = ["AC-002-01"];
  f.save();
  fail(check(), /AC-002-01/);
  const heading = "#### AC-002-01. 뉴스\n";
  f.write("docs/PRD.md", heading);
  fail(check(), /AC-002-01/);
  f.write("docs/PRD.md", heading + "목록\n" + heading + "다른 목록");
  fail(check(), /AC-002-01/);
  f.write("docs/PRD.md", heading + "목록");
  pass(check());
  pass(f.trace());
});

test("승인 뒤 구현 커밋에서 참조한 PRD만 바뀌어도 재승인을 요구한다", t => {
  const f = fixture(t);
  f.write("docs/PRD.md", "#### AC-001-01. 뉴스\n- Then: 상세 표시");
  f.integrate();
  fail(f.records(), /승인 뒤 PRD/);
});

test("승인한 PRD가 구현 뒤 작업 트리에서 달라지면 막되 다른 기능의 기준 변경은 허용한다", t => {
  const f = fixture(t);
  f.integrate();
  const original = "# PRD\n#### AC-001-01. 뉴스\n- Then: 목록 표시";
  f.write("docs/PRD.md", original + "\n#### AC-002-01. 알림\n- Then: 알림 표시");
  pass(f.records("--base", f.base));
  f.write("docs/PRD.md", original.replace("목록 표시", "상세 표시"));
  fail(f.records("--base", f.base), /승인 뒤 PRD/);
});
