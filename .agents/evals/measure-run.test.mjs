import test from "node:test";
import assert from "node:assert/strict";
import { measure } from "./measure-run.mjs";

const event = (type, ms, fields) => ({ type: "event_msg", timestamp: new Date(ms).toISOString(), payload: { type, ...fields } });
const usage = n => event("token_count", 6, { info: { total_token_usage: { input_tokens: n, cached_input_tokens: 3, output_tokens: 1 } } });
const spawn = name => event("function_call", 4, { name: "spawn_agent", arguments: JSON.stringify({ task_name: name, fork_turns: "none", message: "secret" }) });
function log(id, parent, path, start, end, calls = []) {
  return [
    { type: "session_meta", payload: { id, parent_thread_id: parent, agent_path: path } },
    event("task_started", start, { turn_id: id }),
    { type: "turn_context", payload: { model: "model", effort: "high" } },
    ...calls, usage(8), usage(12), event("task_complete", end, { turn_id: id }),
  ];
}
const root = log("r", null, undefined, 1, 12, [spawn("pm")]);
const pm = log("p", "r", "/root/pm", 3, 9, [spawn("ui")]);
const ui = log("u", "p", "/root/pm/ui", 5, 10);

test("부모와 손자까지 마지막 누적치만 더하고 병렬 시간은 한 번만 센다", async () => {
  const result = await measure([pm, root, ui]);
  assert.deepEqual(result.total, { fresh: 27, cached: 9, output: 3 });
  assert.equal(result.elapsedMs, 11);
  assert.equal(result.spawn, 2);
  assert.doesNotMatch(JSON.stringify(result), /secret/);
});
test("하위 누락, 다른 부모, 무관한 세션, 중단과 중복을 정상 집계하지 않는다", async () => {
  for (const streams of [[root, pm], [root, pm, log("u", "r", "/root/pm/ui", 5, 10)],
    [root, pm, ui, log("z", null, undefined, 2, 8)], [root, pm, ui.slice(0, -1)], [root, pm, ui, ui]]) {
    await assert.rejects(measure(streams));
  }
});

test("재호출 누적치로 교체하고 마지막 턴 사용량 누락은 거부한다", async () => {
  const followup = event("function_call", 9, { name: "followup_task" });
  const leader = log("r", null, undefined, 1, 16, [spawn("review"), followup]);
  const reviewer = log("v", "r", "/root/review", 2, 8);
  reviewer.push(event("task_started", 10, { turn_id: "again" }), usage(20), event("task_complete", 14, { turn_id: "again" }));
  const result = await measure([leader, reviewer]);
  assert.equal(result.followup, 1);
  assert.equal(result.total.fresh, 26);
  reviewer.splice(-2, 1);
  await assert.rejects(measure([leader, reviewer]));
});

test("다른 대화 상속 조건과 세션 중단을 정상 결과에서 제외한다", async () => {
  const inherited = spawn("pm");
  inherited.payload.arguments = JSON.stringify({ task_name: "pm", fork_turns: "all" });
  await assert.rejects(measure([log("r", null, undefined, 1, 12, [inherited]), pm, ui]));
  await assert.rejects(measure([root, pm, [...ui, event("turn_aborted", 11)]]));
});

test("동시 실행 한도에 걸린 호출은 시도에만 포함하고 재시도 세션은 한 번만 센다", async () => {
  const first = spawn("pm");
  first.payload.call_id = "blocked";
  const failed = event("function_call_output", 5, { call_id: "blocked", output: "collab spawn failed: agent thread limit reached" });
  const retry = spawn("pm");
  retry.payload.call_id = "retry";
  const leader = log("r", null, undefined, 1, 12, [first, retry, failed]);
  const result = await measure([leader, pm, ui]);
  assert.equal(result.spawn, 3);
  assert.equal(result.failedSpawns, 1);
  assert.equal(result.total.fresh, 27);
  await assert.rejects(measure([leader]));
  await assert.rejects(measure([log("r", null, undefined, 1, 12, [first, retry]), pm, ui]));
});

test("세션별 첫 요청의 전체·캐시·신규 입력과 이후 신규 입력을 분리한다", async () => {
  const result = await measure([pm, root, ui]);
  assert.deepEqual(result.firstInput, { input: 24, cached: 9, fresh: 15 });
  assert.equal(result.laterFresh, 12);
  assert.deepEqual(result.sessions[0].firstInput, { input: 8, cached: 3, fresh: 5 });
  assert.equal(result.total.fresh, result.firstInput.fresh + result.laterFresh);
  await assert.rejects(measure([log("a", null, undefined, 1, 7, [usage(1)])]), /사용량/);
});
