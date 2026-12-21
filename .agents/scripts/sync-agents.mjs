#!/usr/bin/env node
// 에이전트 단일 원본(.agents/agents/*.md)에서 런타임별 정의를 생성한다.
//   .codex/agents/<name>.toml  (Codex)
//   .claude/agents/<name>.md   (Claude Code)
// 사용: node .agents/scripts/sync-agents.mjs [--check]
//   --check  생성 결과가 현재 파일과 다르면 목록을 출력하고 종료 코드 1을 반환한다.
import { readFileSync, writeFileSync, readdirSync, existsSync, unlinkSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const srcDir = join(root, ".agents", "agents");
const targets = {
  codex: { dir: join(root, ".codex", "agents"), ext: ".toml", render: renderCodex },
  claude: { dir: join(root, ".claude", "agents"), ext: ".md", render: renderClaude },
};
const check = process.argv.includes("--check");

function parse(file) {
  const text = readFileSync(file, "utf8");
  const m = text.match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/);
  if (!m) throw new Error(`${file}: frontmatter가 없다`);
  const meta = {};
  for (const line of m[1].split("\n")) {
    if (!line.trim()) continue;
    const i = line.indexOf(":");
    if (i < 0) throw new Error(`${file}: 잘못된 frontmatter 행 "${line}"`);
    meta[line.slice(0, i).trim()] = line.slice(i + 1).trim();
  }
  for (const key of ["name", "description", "codex_model", "codex_effort"]) {
    if (!meta[key]) throw new Error(`${file}: ${key}가 없다`);
  }
  const body = m[2].replace(/^\n+/, "").replace(/\s+$/, "") + "\n";
  if (body.includes("'''")) throw new Error(`${file}: 본문에 ''' 를 쓸 수 없다`);
  return { meta, body };
}

const list = (v) => (v ? v.split(",").map((s) => s.trim()).filter(Boolean) : []);
const src = (name) => `.agents/agents/${name}.md`;

function renderCodex({ meta, body }) {
  const lines = [
    `# 생성 파일. ${src(meta.name)}을 고친 뒤 node .agents/scripts/sync-agents.mjs를 실행한다.`,
    `name = ${JSON.stringify(meta.name)}`,
    `description = ${JSON.stringify(meta.description)}`,
    `model = ${JSON.stringify(meta.codex_model)}`,
    `model_reasoning_effort = ${JSON.stringify(meta.codex_effort)}`,
    `developer_instructions = '''`,
    body + `'''`,
  ];
  const off = list(meta.codex_features_off);
  if (off.length) {
    lines.push("", "# 도구 제한은 이 역할에 적용된다. 샌드박스와 승인 정책은 부모 세션에서 상속된다.", "[features]");
    for (const f of off) lines.push(`${f} = false`);
  }
  return lines.join("\n") + "\n";
}

function renderClaude({ meta, body }) {
  const fm = [`name: ${meta.name}`, `description: ${meta.description}`];
  if (meta.claude_tools) fm.push(`tools: ${list(meta.claude_tools).join(", ")}`);
  if (meta.claude_model) fm.push(`model: ${meta.claude_model}`);
  return `---\n${fm.join("\n")}\n---\n\n<!-- 생성 파일. ${src(meta.name)}을 고친 뒤 node .agents/scripts/sync-agents.mjs를 실행한다. -->\n\n${body}`;
}

const agents = readdirSync(srcDir)
  .filter((f) => f.endsWith(".md"))
  .map((f) => {
    const parsed = parse(join(srcDir, f));
    if (parsed.meta.name + ".md" !== f) throw new Error(`${f}: 파일명과 name이 다르다`);
    return parsed;
  });
const drift = [];

// runtimes를 생략하면 모든 런타임에 생성한다.
const runtimesOf = (a) => (a.meta.runtimes ? list(a.meta.runtimes) : Object.keys(targets));
for (const a of agents) {
  for (const r of runtimesOf(a)) if (!targets[r]) throw new Error(`${a.meta.name}: 알 수 없는 런타임 ${r}`);
}

// Codex에서 앱·플러그인을 끈 역할이 Claude Code에서 외부 도구(MCP)를 모두 물려받지 않게 한다.
const blocksExternal = (a) => list(a.meta.codex_features_off).some((f) => f === "apps" || f === "plugins");
const unrestricted = agents.filter((a) => runtimesOf(a).includes("claude") && blocksExternal(a) && !a.meta.claude_tools);
if (unrestricted.length) {
  throw new Error(
    "codex_features_off로 apps·plugins를 끈 역할은 claude_tools도 정한다. 생략하면 Claude Code에서 외부 도구를 모두 쓴다: " +
      unrestricted.map((a) => a.meta.name).join(", "),
  );
}

for (const [runtime, { dir, ext, render }] of Object.entries(targets)) {
  const selected = agents.filter((a) => runtimesOf(a).includes(runtime));
  const names = new Set(selected.map((a) => a.meta.name));
  for (const agent of selected) {
    const out = join(dir, agent.meta.name + ext);
    const next = render(agent);
    const prev = existsSync(out) ? readFileSync(out, "utf8") : null;
    if (prev === next) continue;
    drift.push(out);
    if (!check) writeFileSync(out, next);
  }
  // 원본이 없거나 이 런타임 대상이 아닌 생성 파일은 제거한다.
  for (const f of readdirSync(dir)) {
    if (!f.endsWith(ext) || names.has(f.slice(0, -ext.length))) continue;
    const out = join(dir, f);
    if (!readFileSync(out, "utf8").includes("생성 파일.")) continue;
    drift.push(out + " (제거)");
    if (!check) unlinkSync(out);
  }
}

const rel = (p) => p.slice(root.length + 1);
if (check) {
  if (drift.length) {
    console.error("에이전트 정의가 원본과 다르다. node .agents/scripts/sync-agents.mjs를 실행한다.\n" + drift.map(rel).join("\n"));
    process.exit(1);
  }
  console.log(`에이전트 정의 ${agents.length}개 동기화 상태 확인`);
} else {
  console.log(drift.length ? "갱신:\n" + drift.map(rel).join("\n") : "변경 없음");
}
