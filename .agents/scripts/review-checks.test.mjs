import test from "node:test";
import assert from "node:assert/strict";
import { plan } from "./review-checks.mjs";

const input = { areas: ["frontend"], snapshot: "one" };
test("검토 영역에 맞는 명령만 계획하고 설정이 없는 영역은 자동 통과시키지 않는다", () => {
  assert.deepEqual(plan(input).map((c) => c.command), ["lint", "typecheck", "check:unused", "check:duplicates"]);
  assert.equal(plan({ areas: ["admin"] }).length, 2);
  assert.ok(plan({ areas: ["backend"] }).some(c => c.command === "java-static" && c.external && !c.reuse));
});

test("같은 후보에서 검증한 성공 근거만 재사용한다", () => {
  const [check] = plan(input);
  const evidence = { ...check, snapshot: "one", environment: "env", status: "pass", exit_code: 0 };
  assert.equal(plan(input, "env", [evidence])[0].reuse, true);
  for (const change of [{ snapshot: "two" }, { environment: "other" }, { command: "build" }, { status: "error" }, { exit_code: 1 }])
    assert.equal(plan(input, "env", [{ ...evidence, ...change }])[0].reuse, false);
  assert.equal(plan(input, undefined, [evidence])[0].reuse, false);
});

test("세션 변경은 자바 정적 검사와 세 가지 보안 근거를 같은 후보에서 모두 요구한다", async () => {
  const { criticalTemplate, criticalGaps } = await import("./review-checks.mjs");
  const session = { areas: ["backend"], mode: "worktree", snapshot: "a".repeat(64), head_sha: "b".repeat(40) };
  const form = criticalTemplate(session);
  const report = form.replaceAll("skipped | -", "pass | 검사 로그 12행");
  for (const name of ["backend:java-static", "backend:complexity", "backend:duplicates", "security:owasp", "security:secrets", "security:dependencies"]) {
    assert.ok(form.includes(name), name);
    const row = report.split("\n").find(line => line.includes(name));
    for (const invalid of ["", row + "\n" + row, row.replace("pass", "skipped"), row.replace("pass", "error"),
      row.replace("pass", "fail"), row.replace(session.snapshot, session.head_sha), row.replace("검사 로그 12행", "미실행"),
      row.replace(/static-analyzer|security-auditor/, "change-reviewer")]) {
      assert.ok(criticalGaps(session, report.replace(row, invalid)).length, invalid);
    }
  }
  assert.deepEqual(criticalGaps(session, report), []);
  for (const invalid of ["리뷰어: static-analyzer, security-auditor", form, report + "\n" + report])
    assert.ok(criticalGaps(session, invalid).length);
});

test("프런트와 관리자 복합 변경은 각 앱의 기존 명령과 보안 검사를 모두 확인한다", async () => {
  const { criticalTemplate, criticalGaps } = await import("./review-checks.mjs");
  const change = { areas: ["frontend", "admin"], mode: "commit", head_sha: "e".repeat(40) };
  const report = criticalTemplate(change).replaceAll("skipped | -", "pass | CI job 18");
  assert.match(report, /frontend:check:duplicates/);
  assert.match(report, /admin:typecheck/);
  assert.doesNotMatch(report, /backend:/);
  assert.deepEqual(criticalGaps(change, report), []);
  assert.ok(criticalGaps({ ...change, head_sha: "d".repeat(40) }, report).length);
  assert.match(criticalTemplate({ ...change, areas: [".github"] }), /shared:static/);
});
