import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

function fixture(t, runtime) {
  const cwd = realpathSync(mkdtempSync(join(tmpdir(), "usage-")));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const script = fileURLToPath(new URL("local-usage.mjs", import.meta.url));
  const run = (arg, event = {}) => JSON.parse(execFileSync(process.execPath, [script, arg], {
    cwd, env: { ...process.env, CODEX_HOME: cwd }, input: JSON.stringify(event), encoding: "utf8", stdio: "pipe"
  }));
  const record = (rows, child) => {
    const file = join(cwd, "input.jsonl");
    writeFileSync(file, rows.map(row => JSON.stringify(row)).join("\n"));
    const event = { session_id: "private-session", hook_event_name: "Stop", transcript_path: file };
    if (child) Object.assign(event, { hook_event_name: "SubagentStop", agent_id: child,
      agent_transcript_path: file, transcript_path: "/not-the-child" });
    assert.deepEqual(run(runtime, event), {});
  };
  return { record, read: () => run("--report"), cwd };
}

test("종료 훅이 누락돼도 현재 작업 폴더의 Codex 세션만 복구하고 기존 기록과 중복하지 않는다", async t => {
  const { cwd, read, record } = fixture(t, "codex");
  const { DatabaseSync } = await import("node:sqlite");
  const db = new DatabaseSync(join(cwd, "state_5.sqlite"));
  t.after(() => db.close());
  db.exec("CREATE TABLE threads (id TEXT PRIMARY KEY, cwd TEXT, rollout_path TEXT)");
  mkdirSync(join(cwd, "sessions"));
  const rows = (id, input_tokens, path = cwd) => [
    { type: "session_meta", payload: { cwd: path, id, session_id: "private-session" } },
    { type: "event_msg", payload: { type: "token_count", info: {
      total_token_usage: { input_tokens, cached_input_tokens: 3, output_tokens: 2 }
    } } }
  ];
  function log(id, input, path = cwd) {
    const file = join(cwd, "sessions", id + ".jsonl");
    db.prepare("INSERT OR REPLACE INTO threads VALUES (?, ?, ?)").run(id, path, file);
    writeFileSync(file, rows(id, input, path).map(row => JSON.stringify(row)).join("\n"));
    return file;
  }
  record(rows("private-session", 10));
  log("private-session", 40);
  log("child", 12);
  log("elsewhere", 100, cwd + "-other");
  const data = read();
  assert.deepEqual(data.total, { fresh: 46, cached: 6, output: 4 });
  assert.equal(data.sessions.length, 1);
  assert.equal(data.sessions[0].agents, 1);
  assert.equal(data.missing, 0);
  assert.deepEqual(read(), data);
  const child = log("child", 30);
  assert.equal(read().total.fresh, 64);
  writeFileSync(child, "{");
  assert.equal(read().total.fresh, 64);
  assert.equal(read().missing, 1);
  log("child", 32);
  assert.equal(read().missing, 0);
  const wrong = log("wrong", 100);
  writeFileSync(wrong, rows("wrong", 100, cwd + "-other").map(row => JSON.stringify(row)).join("\n"));
  db.prepare("INSERT INTO threads VALUES (?, ?, ?)").run("outside", cwd, join(cwd, "input.jsonl"));
  writeFileSync(join(cwd, "input.jsonl"), rows("outside", 100).map(row => JSON.stringify(row)).join("\n"));
  const invalid = read();
  assert.equal(invalid.missing, 2);
  assert.equal(invalid.total.fresh, 66);
  db.exec("DROP TABLE threads");
  assert.equal(read().total.fresh, 66);
});

test("Codex의 종료와 하위 역할 재호출은 세션별 마지막 누적값만 저장한다", t => {
  const { record, read, cwd } = fixture(t, "codex");
  const rows = (id, n) => [
    { type: "session_meta", payload: { id, session_id: "private-session" } },
    { type: "response_item", payload: { type: "message", text: "PRIVATE MESSAGE" } },
    ...[10, n].map(input_tokens => ({ type: "event_msg", payload: { type: "token_count",
      info: { total_token_usage: { input_tokens, cached_input_tokens: 3, output_tokens: 2 } } } }))
  ];
  record(rows("private-session", 40));
  record(rows("child", 12), "child");
  record(rows("child", 30), "child");
  record(rows("private-session", 40));
  const data = read();
  assert.deepEqual(data.total, { fresh: 64, cached: 6, output: 4 });
  assert.equal(data.sessions.length, 1);
  assert.equal(data.sessions[0].agents, 1);
  assert.equal(data.sessions[0].firstFresh, 14);
  for (const name of readdirSync(join(cwd, ".harness/usage"))) {
    assert.doesNotMatch(name + readFileSync(join(cwd, ".harness/usage", name)), /PRIVATE|private-session|input.jsonl/);
  }
  record([], "other");
  assert.equal(read().missing, 1);
  record(rows("other", 15), "other");
  assert.equal(read().missing, 0);
});

test("Claude의 같은 메시지 조각은 한 번만 세고 캐시 생성과 읽기를 구분한다", t => {
  const { record, read } = fixture(t, "claude");
  const event = (id, output_tokens) => ({ type: "assistant", message: { id, usage: {
    input_tokens: 8, cache_creation_input_tokens: 2, cache_read_input_tokens: 6, output_tokens
  } } });
  record([event("1", 2), event("1", 5), event("2", 4)]);
  record([event("3", 3)], "agent");
  assert.deepEqual(read().total, { fresh: 30, cached: 18, output: 12 });
});

test("두 런타임 모두 종료와 하위 역할 종료 시 사용량을 기록한다", () => {
  for (const [name, runtime] of [[".codex/hooks.json", "codex"], [".claude/settings.json", "claude"]]) {
    const { hooks } = JSON.parse(readFileSync(new URL("../../" + name, import.meta.url)));
    for (const event of ["Stop", "SubagentStop"])
      assert.ok(hooks[event]?.some(group => group.hooks.some(h =>
        h.command.includes("local-usage.mjs") && h.command.endsWith(runtime))));
  }
});

test("기록 중인 로그를 훅이 읽지 못하면 직전 합계를 유지하고 누락으로 표시한다", t => {
  const { record, read } = fixture(t, "codex");
  const rows = [
    { type: "session_meta", payload: { id: "private-session" } },
    { type: "event_msg", payload: { type: "token_count", info: {
      total_token_usage: { input_tokens: 10, cached_input_tokens: 4, output_tokens: 2 }
    } } }
  ];
  record(rows);
  record([]);
  assert.equal(read().missing, 1);
  assert.equal(read().total.fresh, 6);
  record(rows);
  assert.equal(read().missing, 0);
});
