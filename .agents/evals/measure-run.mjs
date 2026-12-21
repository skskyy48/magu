// 독립 실행 한 건의 리더·하위 세션만 받는다. 대화와 명령은 출력하지 않는다.
import { createReadStream } from "node:fs";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { summarize } from "../scripts/harness-usage.mjs";

export async function measure(streams) {
  const records = [];
  let first = Infinity, last = -Infinity, failedSpawns = 0;
  async function* inspect(stream) {
    const record = { children: [], models: new Set() };
    records.push(record);
    let turn, usage, complete = false;
    for await (const event of stream) {
      const { type, payload: p, timestamp } = event;
      if (type === "session_meta") {
        record.id = p.id;
        record.path = p.agent_path ?? "/root";
        record.parent = p.parent_thread_id ?? p.source?.subagent?.thread_spawn?.parent_thread_id;
      }
      if (type === "turn_context") record.models.add([p.model, p.effort].join("/"));
      if (p.type === "task_started") {
        if (turn || !p.turn_id) throw new Error("시작 기록 오류");
        turn = p.turn_id;
        usage = false;
        first = Math.min(first, Date.parse(timestamp));
      }
      if (p.type === "token_count" && p.info?.total_token_usage) usage = true;
      if (p.type === "task_complete") {
        if (!turn || turn !== p.turn_id || !usage) throw new Error("시작 기록 또는 턴 사용량 누락");
        turn = undefined;
        complete = true;
        last = Math.max(last, Date.parse(timestamp));
      }
      if (p.type === "turn_aborted") throw new Error("중단된 실행");
      if (p.type === "function_call" && p.name === "spawn_agent") {
        const { task_name, fork_turns } = JSON.parse(p.arguments);
        if (fork_turns !== "none") throw new Error("대화 상속 조건 불일치");
        record.children.push({ name: task_name, callId: p.call_id });
      }
      // 명시적으로 실패한 호출만 제외한다. 같은 이름의 재시도는 별도 세션을 요구한다.
      if (p.type === "function_call_output" && p.call_id && typeof p.output === "string" &&
          p.output.startsWith("collab spawn failed:")) {
        const index = record.children.findIndex(child => child.callId === p.call_id);
        if (index !== -1) {
          record.children.splice(index, 1);
          failedSpawns++;
        }
      }
      yield event;
    }
    if (turn || !complete) throw new Error("완료되지 않은 세션");
  }
  const { total, sessions, repeatedCalls } = await summarize(streams.map(inspect));
  const byPath = new Map(records.map(r => [r.path, r]));
  const root = byPath.get("/root");
  if (!root || root.parent || byPath.size !== records.length) throw new Error("리더 누락 또는 역할 경로 중복");
  function verify(parent) {
    byPath.delete(parent.path);
    for (const { name } of parent.children) {
      const child = byPath.get(parent.path + "/" + name);
      if (!child || child.parent !== parent.id) throw new Error("하위 세션 누락 또는 부모 불일치");
      verify(child);
    }
  }
  verify(root);
  if (byPath.size || !Number.isFinite(last - first) || last < first) throw new Error("세션 범위 오류");
  const sum = key => sessions.reduce((n, row) => n + row[key], 0);
  const firstInput = { input: 0, cached: 0, fresh: 0 };
  for (const session of sessions)
    for (const key of Object.keys(firstInput)) firstInput[key] += session.firstInput[key];
  return {
    firstInput, laterFresh: total.fresh - firstInput.fresh,
    total, elapsedMs: last - first, spawn: sum("spawn"), failedSpawns, followup: sum("followup"), repeatedCalls,
    sessions: sessions.map(({ role, firstInput, fresh, cached, output, completed }, i) =>
      ({ role, models: [...records[i].models], firstInput, fresh, cached, output, completed })),
  };
}

async function* read(file) {
  for await (const line of createInterface({ input: createReadStream(file) })) yield JSON.parse(line);
}

if (process.argv[1] === fileURLToPath(import.meta.url))
  console.log(JSON.stringify(await measure(process.argv.slice(2).map(read)), null, 2));
