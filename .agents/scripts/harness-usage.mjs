// 지정한 Codex JSONL만 사후 집계한다. 명령·대화·출력 원문을 내보내지 않는다.
import { createReadStream } from "node:fs";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";

export async function* events(file) {
  for await (const line of createInterface({ input: createReadStream(file) })) {
    try { yield JSON.parse(line); }
    catch { throw new Error("JSONL 형식을 확인한다"); }
  }
}

export async function summarize(streams) {
  const total = { fresh: 0, cached: 0, output: 0 };
  const sessions = [], ids = new Set(), calls = new Set(), reads = new Map();
  function record(file) {
    if (/^(?:AGENTS\.md|(?:\.agents|frontend|admin|backend|docs|contracts)\/)/.test(file))
      reads.set(file, (reads.get(file) ?? 0) + 1);
  }
  let repeatedCalls = 0;
  for (const stream of streams) {
    let meta, usage, start, end;
    const names = new Map();
    const row = { bytes: 0, toolBytes: Object.create(null), spawn: 0, followup: 0, completed: 0 };
    for await (const { type, timestamp, payload: p } of stream) {
      if (type === "session_meta") meta = p;
      if (p.type === "task_started") start ??= timestamp;
      if (p.type === "task_complete") { row.completed++; end = timestamp; }
      if (p.type === "token_count" && p.info?.total_token_usage) {
        usage = p.info.total_token_usage;
        const { input_tokens: input, cached_input_tokens: cached } = usage;
        if (![input, cached].every(n => Number.isSafeInteger(n) && n >= 0) || cached > input)
          throw new Error("사용량 형식 오류");
        row.firstInput ??= { input, cached, fresh: input - cached };
      }
      if (p.type === "function_call" && p.name === "spawn_agent") row.spawn++;
      if (p.type === "function_call" && p.name === "followup_task") row.followup++;
      if (["function_call_output", "custom_tool_call_output"].includes(p.type)) {
        const bytes = Buffer.byteLength(typeof p.output === "string" ? p.output : JSON.stringify(p.output ?? []));
        const tool = names.get(p.call_id) ?? "unknown";
        row.bytes += bytes;
        row.toolBytes[tool] = (row.toolBytes[tool] ?? 0) + bytes;
        names.delete(p.call_id);
      }
      if (!["function_call", "custom_tool_call"].includes(p.type)) continue;
      names.set(p.call_id, p.name);
      if (!["exec", "exec_command"].includes(p.name)) continue;
      const input = p.input ?? p.arguments;
      const hash = createHash("sha256").update(input).digest("hex");
      if (calls.has(hash)) repeatedCalls++;
      calls.add(hash);
      // 명령을 실행하지 않고 명시된 파일과 줄 범위만 센다.
      for (const match of input.matchAll(/\bcat ((?:[.\w/-]+\.\w+(?: +|(?=["'\\;|\n]|$)))+)/g))
        for (const file of match[1].trim().split(/ +/)) record(file);
      for (const [, range, file] of input.matchAll(/\bsed -n ['"]?(\d+,\d+)p['"]? ([.\w/-]+\.\w+)/g))
        record(file + "#" + range);
    }
    if (!meta?.id || ids.has(meta.id) || !usage) throw new Error("세션 ID 중복 또는 사용량 누락");
    ids.add(meta.id);
    const { input_tokens: input, cached_input_tokens: cached, output_tokens: output } = usage;
    if (!Number.isSafeInteger(output) || output < 0 || row.firstInput.fresh > input - cached || row.firstInput.cached > cached)
      throw new Error("사용량 형식 오류");
    Object.assign(row, { role: meta.agent_path ?? "root", fresh: input - cached, cached, output });
    if (start && end) row.elapsedMs = Date.parse(end) - Date.parse(start);
    for (const key of Object.keys(total)) total[key] += row[key];
    sessions.push(row);
  }
  if (!sessions.length) throw new Error("리더와 하위 세션의 JSONL 경로를 지정한다");
  const repeatedReads = Object.fromEntries([...reads].filter(([, n]) => n > 1).sort((a, b) => b[1] - a[1]));
  return { total, sessions, repeatedCalls, repeatedReads };
}

if (process.argv[1] === fileURLToPath(import.meta.url))
  console.log(JSON.stringify(await summarize(process.argv.slice(2).map(events)), null, 2));
