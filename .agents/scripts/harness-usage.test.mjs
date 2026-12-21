import test from "node:test";
import assert from "node:assert/strict";
import { summarize } from "./harness-usage.mjs";

function* events(id) {
  yield { type: "session_meta", payload: { id, agent_path: id } };
  for (const n of [10, 30]) {
    yield { payload: { type: "custom_tool_call", call_id: n, name: "exec", input: 'await tools.exec_command({cmd:"cat docs/A.md"})' } };
    yield { payload: { type: "custom_tool_call_output", call_id: n, output: "secret" } };
    yield { payload: { type: "token_count", info: { total_token_usage: { input_tokens: n, cached_input_tokens: 5, output_tokens: 2 } } } };
  }
}
test("누적치의 마지막 값만 합하고 원문 없이 반복 조회를 센다", async () => {
  const result = await summarize([events("a"), events("b")]);
  assert.deepEqual(result.total, { fresh: 50, cached: 10, output: 4 });
  assert.equal(result.repeatedReads["docs/A.md"], 4);
  assert.equal(result.repeatedCalls, 3);
  assert.equal(result.sessions[0].bytes, 12);
  assert.equal(result.sessions[0].toolBytes.exec, 12);
  assert.doesNotMatch(JSON.stringify(result), /secret|cat docs/);
  await assert.rejects(summarize([events("a"), events("a")]));
  await assert.rejects(summarize([[]]));
});

test("같은 구간 읽기만 묶고 다른 구간은 나눈다", async () => {
  const read = range => ({ payload: { type: "custom_tool_call", name: "exec", input: `sed -n '${range}p' frontend/list.ts` } });
  const data = await summarize([[...events("root"), read("1,8"), read("1,8"), read("9,10")]]);
  assert.equal(data.repeatedReads["frontend/list.ts#1,8"], 2);
  assert.equal(data.repeatedReads["frontend/list.ts#9,10"], undefined);
});
