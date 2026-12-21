import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), "review-test-"));
  const git = (...args) => execFileSync("git", args, { cwd: dir, encoding: "utf8" }).trim();
  const write = (file, text) => writeFileSync(join(dir, file), text);
  const collect = (...args) => {
    const script = fileURLToPath(new URL("collect-review-input.mjs", import.meta.url));
    const out = execFileSync(process.execPath, [script, ...args], { cwd: dir, encoding: "utf8", stdio: "pipe" }).trim();
    t.after(() => rmSync(out, { recursive: true, force: true }));
    const read = (name) => JSON.parse(readFileSync(join(out, name), "utf8"));
    return { out, ...read("input.json"), changes: read("changes.json") };
  };
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  git("init", "-q");
  mkdirSync(join(dir, "frontend"));
  write("frontend/a.test.ts", "test('case', () => {});\n");
  write("frontend/b.ts", "one\ntwo\n");
  git("add", ".");
  const commit = () => git("-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "fixture");
  commit();
  return { dir, write, git, collect, commit };
}

test("스테이징 검토는 미추적 파일과 나중에 편집한 내용을 제외한다", (t) => {
  const { git, write, collect } = fixture(t);
  write("frontend/a.test.ts", "test.skip('secret-value', () => {});\n");
  git("add", ".");
  const staged = collect("--staged");
  assert.match(JSON.stringify(staged.gates), /건너뛰기/);
  assert.doesNotMatch(JSON.stringify(staged), /secret-value/);
  write("frontend/a.test.ts", "test('case', () => {});\n");
  write("extra.ts", "more");
  assert.equal(collect("--staged").snapshot, staged.snapshot);
  assert.deepEqual(collect().gates, []);
  assert.throws(() => collect("--staged", "--head", "HEAD"));
});

test("작업 트리 지문은 새 파일과 링크 자체를 포함하고 리뷰 보고서는 제외한다", (t) => {
  const { dir, collect, write } = fixture(t);
  write("frontend/새 파일.ts", "one");
  symlinkSync("missing", join(dir, "link"));
  const a = collect();
  assert.equal(a.changes.length, 2);
  mkdirSync(join(dir, "_workspace/reviews/x"), { recursive: true });
  write("_workspace/reviews/x/REVIEW_REPORT.md", "report");
  assert.equal(collect().snapshot, a.snapshot);
  write("frontend/새 파일.ts", "two");
  assert.notEqual(collect().snapshot, a.snapshot);
});

test("커밋 비교는 이름 변경 양쪽과 줄 수를 보존하며 지정 경로만 검사한다", (t) => {
  const { dir, git, commit, collect, write } = fixture(t);
  renameSync(join(dir, "frontend/b.ts"), join(dir, "frontend/new name.ts"));
  write("frontend/a.test.ts", "test.skip('case', () => {});\n");
  git("add", "-A");
  commit();
  const args = ["--base", "HEAD~", "--head", "HEAD"];
  const data = collect(...args);
  assert.deepEqual(data.changes.find((c) => c.status === "R"), {
    status: "R", from: "frontend/b.ts", path: "frontend/new name.ts", added: 0, removed: 0,
  });
  assert.equal(data.changes[0].added, 1);
  assert.deepEqual(collect(...args, "--", "frontend/new name.ts").gates, []);
});

test("한글과 공백이 있는 테스트 파일의 단언 감소 위치를 보존한다", (t) => {
  const { git, write, collect, commit } = fixture(t);
  const file = "frontend/목록 정렬.test.ts";
  write(file, "expect(1).toBe(1);\n");
  git("add", ".");
  commit();
  write(file, "");
  assert.deepEqual(collect().gates, [{ kind: "단언 감소", where: file + ":1 (base)" }]);
});

test("격리 사본에서만 실행하고 같은 결과 파일은 다음 검사에 재사용한다", (t) => {
  const { dir, git, write, collect, commit } = fixture(t);
  write("frontend/a.ts", "value");
  git("add", ".");
  commit();
  const { out } = collect("--base", "HEAD~", "--head", "HEAD");
  const script = fileURLToPath(new URL("review-checks.mjs", import.meta.url));
  const linked = join(out, "checks.mjs");
  symlinkSync(script, linked);
  assert.match(execFileSync(process.execPath, [linked, "--input", out], { cwd: dir, encoding: "utf8" }), /skipped/);
  const bin = join(out, "pnpm");
  writeFileSync(bin, '#!/bin/sh\necho "fixture $2"\n', { mode: 0o700 });
  const run = (...args) => execFileSync(process.execPath, [script, "--input", out, "--environment", "test", ...args], {
    cwd: dir, env: { PATH: out + ":" + process.env.PATH }, encoding: "utf8", stdio: "pipe",
  });
  assert.match(run(), /skipped/);
  write("extra", "dirty");
  assert.throws(() => run("--isolated"));
  rmSync(join(dir, "extra"));
  const digest = run("--isolated").match(/digest ([a-f0-9]{64})/)?.[1];
  assert.ok(digest);
  const evidence = join(out, "checks/results.json");
  assert.equal(JSON.parse(readFileSync(evidence, "utf8")).length, 4);
  const reuse = () => run("--evidence", evidence, "--digest", digest);
  assert.equal(reuse().match(/reuse/g)?.length, 4);
  assert.doesNotMatch(run("--evidence", evidence), /reuse/);
  const other = collect("--base", "HEAD~", "--head", "HEAD");
  assert.doesNotMatch(execFileSync(process.execPath, [script, "--input", other.out, "--environment", "test",
    "--evidence", evidence, "--digest", digest], { cwd: dir, encoding: "utf8" }), /reuse/);
  const rows = JSON.parse(readFileSync(evidence, "utf8"));
  writeFileSync(rows[0].log, "edited");
  assert.equal(reuse().match(/reuse/g)?.length, 3);
  const retry = run("--isolated", "--evidence", evidence, "--digest", digest);
  const [, newFile, newDigest] = retry.match(/results (.+) digest ([a-f0-9]{64})/);
  assert.equal(run("--evidence", newFile, "--digest", newDigest).match(/reuse/g)?.length, 4);
  writeFileSync(evidence, JSON.stringify(rows.slice(1)));
  assert.doesNotMatch(reuse(), /reuse/);
});

test("인계한 변경 목록은 같은 범위·내용·원본일 때만 재사용한다", (t) => {
  const { dir, write } = fixture(t);
  const script = fileURLToPath(new URL("collect-review-input.mjs", import.meta.url));
  const run = (...args) => JSON.parse(execFileSync(process.execPath, [script, "--handoff", ...args], {
    cwd: dir, encoding: "utf8", stdio: "pipe",
  }));
  write("extra", "a");
  const { out, digest } = run();
  t.after(() => rmSync(out, { recursive: true, force: true }));
  const reuse = (...args) => run("--reuse", out, "--digest", digest, ...args);
  assert.equal(reuse().out, out);
  assert.throws(() => reuse("--staged"));
  assert.throws(() => reuse("--", "frontend"));
  write("extra", "b");
  assert.throws(() => reuse());
  write("extra", "a");
  writeFileSync(join(out, "changes.json"), "[]");
  assert.throws(() => reuse());
});

test("고위험 표는 작업 트리의 새 파일까지 묶고 저장 뒤 다시 수집해도 같은 변경만 통과한다", t => {
  const { dir, write, collect } = fixture(t);
  mkdirSync(join(dir, "backend"));
  write("backend/Session.java", "fixture");
  const script = fileURLToPath(new URL("review-checks.mjs", import.meta.url));
  const run = (...args) => execFileSync(process.execPath, [script, "--input", collect().out, ...args],
    { cwd: dir, encoding: "utf8", stdio: "pipe" });
  assert.match(run(), /java-static skipped/);
  const report = "_workspace/reviews/phase6-cookie/REVIEW_REPORT.md";
  mkdirSync(dirname(join(dir, report)), { recursive: true });
  const form = run("--critical");
  write(report, form);
  assert.throws(() => run("--report", report), /검사 미완료/);
  write(report, form.replaceAll("skipped | -", "pass | CI job 33"));
  assert.match(run("--report", report), /기록 확인/);
  write("backend/Session.java", "new fixture");
  assert.throws(() => run("--report", report), /검사 미완료/);
});

test("백엔드 격리 실행은 정적 검사 도구 없이 성공 종료하지 않는다", t => {
  const { dir, git, write, collect, commit } = fixture(t);
  mkdirSync(join(dir, "backend"));
  write("backend/Session.java", "example");
  git("add", ".");
  commit();
  const { out } = collect("--base", "HEAD~", "--head", "HEAD");
  const script = fileURLToPath(new URL("review-checks.mjs", import.meta.url));
  assert.throws(() => execFileSync(process.execPath,
    [script, "--input", out, "--environment", "test", "--isolated"], { cwd: dir, stdio: "pipe" }),
    error => error.status === 1 && /java-static skipped/.test(error.stdout.toString()));
});
