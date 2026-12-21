// 종료 훅은 JSONL 하나를 기록하고 조회 시 현재 작업 폴더의 누락분을 보완한다.
import { createHash, randomUUID } from "node:crypto";
import { createReadStream, existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, renameSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, sep } from "node:path";
import { createInterface } from "node:readline";

const dir = ".harness/usage";
const hash = value => createHash("sha256").update(value).digest("hex").slice(0, 24);
const empty = () => ({ fresh: 0, cached: 0, output: 0 });
function add(total, row) {
  for (const key of ["fresh", "cached", "output"]) total[key] += row[key];
}

async function* events(file) {
  const lines = createInterface({ input: createReadStream(file), crlfDelay: Infinity });
  for await (const line of lines) yield JSON.parse(line);
}

async function codex(file, id, expectedSession) {
  let session, usage;
  for await (const { type, payload } of events(file)) {
    if (type === "session_meta") {
      if (payload.id !== id || (!expectedSession && payload.cwd !== process.cwd())) throw Error();
      session = payload.session_id ?? expectedSession ?? id;
      if (expectedSession && session !== expectedSession) throw Error();
    }
    if (type !== "event_msg" || payload.type !== "token_count") continue;
    const count = payload.info?.total_token_usage;
    if (!count) continue;
    const { input_tokens: input, cached_input_tokens: cached, output_tokens: output } = count;
    if (![input, cached, output].every(n => Number.isSafeInteger(n) && n >= 0) || cached > input) throw Error();
    const fresh = input - cached;
    usage = { fresh, cached, output, firstFresh: usage?.firstFresh ?? fresh };
  }
  if (!session || !usage || usage.firstFresh > usage.fresh) throw Error();
  return { session, usage };
}

async function claude(file) {
  const messages = new Map();
  for await (const row of events(file)) {
    if (row.type !== "assistant" || !row.message?.usage) continue;
    const { id, usage } = row.message;
    const { input_tokens, cache_creation_input_tokens = 0, cache_read_input_tokens = 0, output_tokens } = usage;
    if (!id || ![input_tokens, cache_creation_input_tokens, cache_read_input_tokens, output_tokens]
      .every(n => Number.isSafeInteger(n) && n >= 0)) throw Error();
    messages.set(id, { fresh: input_tokens + cache_creation_input_tokens,
      cached: cache_read_input_tokens, output: output_tokens });
  }
  if (!messages.size) throw Error();
  const total = empty();
  for (const row of messages.values()) add(total, row);
  return { ...total, firstFresh: messages.values().next().value.fresh };
}

async function record(runtime, event) {
  const child = event.hook_event_name === "SubagentStop";
  const session = event.session_id;
  const id = child ? event.agent_id : session;
  const file = child ? event.agent_transcript_path : event.transcript_path;
  if (!session || !id || (!child && event.hook_event_name !== "Stop")) return;
  let usage = null;
  try {
    usage = runtime === "codex" ? (await codex(file, id, session)).usage : await claude(file);
  } catch { /* 기록을 읽지 못한 세션도 누락 건수에 포함한다. */ }
  save(runtime, session, id, child, usage, new Date().toISOString());
}

function save(runtime, session, id, child, usage, updated) {
  const group = hash(runtime + ":" + session);
  const name = join(dir, group + "-" + hash(id) + ".json");
  const data = { runtime, group, child, updated, usage };
  if (!usage && existsSync(name)) {
    data.usage = JSON.parse(readFileSync(name, "utf8")).usage;
    data.stale = true;
  }
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const temp = name + "." + randomUUID();
  writeFileSync(temp, JSON.stringify(data), { flag: "wx", mode: 0o600 });
  renameSync(temp, name);
  return data;
}

async function codexThreads(home) {
  const index = join(home, "state_5.sqlite");
  if (!existsSync(index)) return [];
  let db;
  try {
    const { DatabaseSync } = await import("node:sqlite");
    db = new DatabaseSync(index, { readOnly: true });
    return db.prepare("SELECT id, rollout_path FROM threads WHERE cwd = ?").all(process.cwd());
  } catch {
    console.error("Codex 색인을 읽지 못해 저장된 사용량만 표시합니다.");
    return [];
  } finally {
    db?.close();
  }
}

async function recoverCodex(records) {
  const home = process.env.CODEX_HOME || join(homedir(), ".codex");
  const threads = await codexThreads(home);
  if (!threads.length) return 0;
  const root = join(realpathSync(home), "sessions") + sep;
  let missing = 0;
  for (const { id, rollout_path } of threads) {
    const key = hash(id);
    const previous = records.get(key);
    try {
      const file = realpathSync(rollout_path);
      if (!file.endsWith(".jsonl") || !file.startsWith(root)) throw Error();
      const updated = statSync(file).mtime.toISOString();
      if (previous?.usage && !previous.stale && previous.updated === updated) continue;
      const { session, usage } = await codex(file, id);
      const data = save("codex", session, id, session !== id, usage, updated);
      records.set(key, data);
    } catch {
      if (previous) previous.stale = true;
      else missing++;
    }
  }
  return missing;
}

async function report() {
  const groups = new Map(), total = empty();
  const records = new Map();
  for (const name of existsSync(dir) ? readdirSync(dir) : []) {
    const match = /^[a-f0-9]{24}-([a-f0-9]{24})\.json$/.exec(name);
    if (!match) continue;
    const data = JSON.parse(readFileSync(join(dir, name), "utf8"));
    records.set(data.runtime === "codex" ? match[1] : name, data);
  }
  let missing = await recoverCodex(records);
  for (const { group, runtime, child, updated, usage, stale } of records.values()) {
    const row = groups.get(group) ?? { group, runtime, updated, agents: 0, leader: false,
      missing: 0, firstFresh: 0, ...empty() };
    groups.set(group, row);
    if (child) row.agents++;
    else row.leader = true;
    if (updated > row.updated) row.updated = updated;
    if (!usage || stale) { row.missing++; missing++; }
    if (!usage) continue;
    row.firstFresh += usage.firstFresh;
    add(row, usage);
    add(total, usage);
  }
  const sessions = [...groups.values()].sort((a, b) => b.updated.localeCompare(a.updated));
  for (const row of sessions) if (!row.leader) { row.missing++; missing++; }
  return { total, missing, sessions };
}

const mode = process.argv[2];
if (mode === "--report") console.log(JSON.stringify(await report(), null, 2));
else if (mode === "codex" || mode === "claude") {
  try { await record(mode, JSON.parse(readFileSync(0, "utf8"))); }
  catch { console.error("로컬 사용량 기록 실패"); }
  console.log("{}");
} else process.exitCode = 2;
