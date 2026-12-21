import test from "node:test";
import assert from "node:assert/strict";
import { execFile, execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { setTimeout } from "node:timers/promises";

const script = fileURLToPath(new URL("gradle-test.py", import.meta.url));
function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), "gradle-test-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const cwd = join(root, "backend");
  mkdirSync(cwd);
  execFileSync("git", ["init", "-q"], { cwd: root });
  writeFileSync(join(root, ".gitignore"), "backend/.gradle/\nbackend/build/\n");
  writeFileSync(join(cwd, "gradlew"), `#!/bin/sh
set -eu
mkdir -p build
mkdir build/running || exit 9
trap 'rmdir build/running' EXIT
echo "$*" >> build/calls
sleep 0.45
if [ -e build/fail ]; then rm build/fail; exit 3; fi
mkdir -p build/reports/jacoco/test build/test-results/test
echo '<report/>' > build/reports/jacoco/test/jacocoTestReport.xml
echo '<testsuite tests="1" failures="0" errors="0"/>' > build/test-results/test/TEST-a.xml
`, { mode: 0o755 });
  const run = (...args) => promisify(execFile)("python3", [script, ...args], { cwd });
  const wait = async () => {
    for (let i = 0; i < 100 && !existsSync(join(cwd, "build/calls")); i++) await setTimeout(10);
  };
  const calls = () => readFileSync(join(cwd, "build/calls"), "utf8").trim().split("\n");
  return { run, wait, calls, cwd };
}

test("동시에 요청한 전체 Gradle 검사는 성공한 한 실행만 공유하고 나중 요청은 새로 실행한다", async t => {
  const { run, wait, calls } = fixture(t);
  const first = run();
  await wait();
  const [, proof] = await Promise.all([first, run("--proof")]);
  assert.match(proof.stdout.trim(), /^[a-f0-9]{64}$/);
  assert.deepEqual(calls(), ["test --rerun --no-build-cache"]);
  await run();
  assert.equal(calls().length, 2);
});

test("부분 검사와 전체 검사는 순서대로 실행하고 실패한 검사 결과를 물려주지 않는다", async t => {
  const { run, wait, calls, cwd } = fixture(t);
  mkdirSync(join(cwd, "build"));
  writeFileSync(join(cwd, "build/fail"), "");
  const first = assert.rejects(run(), { code: 3 });
  await wait();
  await Promise.all([first, run(), run("--tests", "AuthTest")]);
  assert.equal(calls().length, 3);
  assert.ok(calls().some(line => line.includes("--tests AuthTest")));
});

test("실행 도중 새 구현 파일이 생기면 성공으로 인정하지 않는다", async t => {
  const { run, wait, cwd } = fixture(t);
  const first = assert.rejects(run(), /변경/);
  await wait();
  writeFileSync(join(cwd, "New.java"), "class New {}");
  await first;
});
