#!/usr/bin/env node
// 기능의 `DESIGN_REVIEW.md` `## 수정 대상` 표를 코드와 diff에 대조한다.
//   --design  설계 승인 전. `기존` 행의 파일·심볼이 현재 코드에 있는지, `신규` 행에 이유가 있고 아직 없는 심볼인지 본다.
//             설계 파일에서 요구사항 ID 없이 재시도·복구·오프라인·동시성을 다루는 줄을 경고한다(범위 기본값). 하지 않는다는 줄은 뺀다.
//   기본      구현 후. `base_rev..head`에서 바뀐 파일이 표나 `BOUNDARY_REVIEW.md`의 `## 범위 밖 변경` 표에 있는지 본다.
//             새로 생긴 export·public 선언이 표에 없거나 `신규` 행이 생기지 않았으면 경고한다(정규식 기반이라 참고 신호).
//             표에 `#심볼` 없이 파일 단위로 올린 파일과 스타일 파일(.css.ts)의 export는 경고하지 않고, 경고는 파일별로 묶는다.
//             테스트·픽스처, Playwright 설정, `shared/api/index.ts`, 리뷰 보고서와 승인 계약이 있는 기능의 `contracts/openapi.yaml`은
//             기능과 함께 바뀌는 동반 파일로 보고 표에 대조하지 않는다. 범위 밖 표에는 실제로 범위 밖인 변경만 남긴다.
// 실패(종료 코드 1): 설계 모드의 잘못된 행, diff 모드의 사유 없는 표 밖 파일. 경고는 종료 코드에 영향을 주지 않는다.
// 사용: node .agents/scripts/check-scope.mjs <slug> [--design] [--roles] [--base <rev>] [--head <rev>] [--root <저장소>]
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { checkDesign, legacyFeatures, specifications } from "./feature-record.mjs";

const args = process.argv.slice(2);
const opt = (name) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};
const valued = ["--base", "--head", "--root"];
const slug = args.find((a, i) => !a.startsWith("--") && !valued.includes(args[i - 1]));
const root = opt("--root") ?? join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const designMode = args.includes("--design");
if (!slug) {
  console.error("사용: check-scope.mjs <slug> [--design] [--roles] [--base <rev>] [--head <rev>] [--root <저장소>]");
  process.exit(2);
}

const featureDir = `_workspace/features/${slug}`;
const read = (p) => (existsSync(join(root, p)) ? readFileSync(join(root, p), "utf8") : null);
const git = (...a) => spawnSync("git", a, { cwd: root, encoding: "utf8", maxBuffer: 64 << 20 });
const fail = (msg) => {
  console.error(msg);
  process.exit(1);
};

// `## 제목` 아래 첫 마크다운 표의 데이터 행을 셀 배열로 돌려준다.
function table(md, heading) {
  const lines = md.split("\n");
  const start = lines.findIndex((l) => l.trim() === `## ${heading}`);
  if (start < 0) return null;
  const rows = [];
  for (const line of lines.slice(start + 1)) {
    if (/^#{1,2} /.test(line)) break;
    if (!line.trim().startsWith("|")) {
      if (rows.length) break;
      continue;
    }
    const cells = line.trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim().replace(/^`|`$/g, ""));
    if (cells.every((c) => /^:?-+:?$/.test(c))) continue;
    rows.push(cells);
  }
  return rows.slice(1); // 머리행 제외
}

const req = JSON.parse(read(`${featureDir}/requirements.json`) ?? "{}");
const v2 = req.record_version === 2;
if (!v2 && (req.record_version !== undefined || read(`${featureDir}/DESIGN.md`) !== null ||
    (existsSync(join(root, ".agents/scripts/legacy-features.json")) && !legacyFeatures(root).has(slug)))) fail("기록 버전 누락 또는 미지원");
const designName = v2 ? "DESIGN.md" : "DESIGN_REVIEW.md";
const boundaryName = v2 ? "INTEGRATION_REPORT.md" : "BOUNDARY_REVIEW.md";
const review = read(`${featureDir}/${designName}`);
if (review === null) fail(`${featureDir}/${designName} 없음`);
const rows = table(review, "수정 대상");
if (!rows?.length) fail(`${featureDir}/${designName}에 \`## 수정 대상\` 표가 없거나 비어 있음`);

const targets = rows.map(([id, target = "", kind = "", reason = ""]) => {
  const [file, symbol] = target.split("#");
  return { id, file, symbol: symbol || null, kind, reason };
});

const escape = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const hasSymbol = (text, symbol) => text !== null && new RegExp(`\\b${escape(symbol)}\\b`).test(text);
const errors = [];
const warnings = [];
const notes = [];
const isTest = (f) => /(^|\/)(tests?|__tests__)\/|\.(spec|test)\.[jt]sx?$|Tests?\.java$/.test(f);

// 이전 설계 기록은 역할 표가 없어도 기존 방식으로 대조한다.
const assignments = table(review, "역할 배정");
const active = new Set();
function checkAssignment(file) {
  if (!v2 && !assignments) return;
  const requireRole = (role) => {
    if (!active.has(role)) errors.push(`${role} 미배정 상태에서 ${file} 변경 — 설계 재검토 필요`);
  };
  if (/^(frontend|admin)\//.test(file)) requireRole("frontend-impl");
  if (file.startsWith("backend/") || file === "contracts/openapi.yaml") requireRole("backend-impl");
  if (file === "contracts/openapi.yaml") {
    requireRole("api-designer");
    if (v2 && req.api !== "changed") errors.push("공유 계약 변경은 api=changed로 재승인 필요");
  }
  if (file.startsWith("backend/src/main/resources/db/migration/")) requireRole("db-migrator");
}
if (v2) {
  checkDesign(req, review, msg => errors.push(msg), !designMode);
  for (const role of req.required_roles ?? []) active.add(role);
  for (const [role, file] of Object.entries(specifications)) {
    if (active.has(role) && !read(`${featureDir}/${file}`)?.trim()) errors.push(role + ": " + file + " 없음");
  }
} else if (args.includes("--roles") || assignments) {
  const designs = specifications;
  const roles = [...Object.keys(designs), "frontend-impl", "backend-impl"];
  for (const [role, status, reason] of assignments ?? []) {
    if (!roles.includes(role) || !["배정", "미배정"].includes(status) || !reason || reason === "-")
      errors.push(`역할 배정 오류: ${role}의 배정 여부와 근거 확인`);
    if (status === "배정") active.add(role);
  }
  for (const role of roles) {
    if (assignments?.filter(([name]) => name === role).length !== 1) errors.push(`역할 배정: ${role} 행이 한 개여야 함`);
    if (active.has(role) && designs[role] && !read(`${featureDir}/${designs[role]}`)?.trim())
      errors.push(`${role}: ${designs[role]} 없음`);
  }
  if (!Object.keys(designs).some((role) => active.has(role))) errors.push("설계자 배정 없음");
  if (!active.has("frontend-impl") && !active.has("backend-impl")) errors.push("구현자 배정 없음");
}

for (const t of targets) {
  if (!["기존", "신규"].includes(t.kind)) errors.push(`${t.id} ${t.file}: 구분은 기존 또는 신규여야 함 (${t.kind || "빈 값"})`);
}

if (designMode) {
  const scopeCreep = /재시도|재전송|복구 경로|오프라인|동시성|동시 요청|중복 요청|retry|offline|concurren/i;
  const declined = /않|없|안 한|빼|범위 밖|out_of_scope|기존|false/;
  // 설계 문서는 요구사항 ID를 `<slug>-002`나 줄인 `002`로 적는다.
  const idPattern = new RegExp(`\\b(${escape(slug)}-)?\\d{3}\\b`);
  for (const name of [...(v2 ? [designName] : []), "UI.md", "API.openapi.yaml", "DB.md", "migration.sql"]) {
    (read(`${featureDir}/${name}`) ?? "").split("\n").forEach((line, i) => {
      if (!/^\s*#/.test(line) && scopeCreep.test(line) && !idPattern.test(line) && !declined.test(line)) warnings.push(`요구사항 ID 없는 재시도·복구 설계 ${name}:${i + 1} — 요구사항 ID를 붙이거나 설계에서 뺀다`);
    });
  }
  for (const t of targets) {
    checkAssignment(t.file);
    const text = read(t.file);
    if (t.kind === "기존") {
      if (text === null) errors.push(`${t.id} ${t.file}: 기존 파일이 없음`);
      else if (t.symbol && !hasSymbol(text, t.symbol)) errors.push(`${t.id} ${t.file}#${t.symbol}: 기존 심볼을 찾지 못함`);
    }
    if (t.kind === "신규") {
      if (!t.reason || t.reason === "-") errors.push(`${t.id} ${t.file}: 신규 행에 이유가 없음`);
      if (t.symbol ? hasSymbol(text, t.symbol) : text !== null) {
        errors.push(`${t.id} ${t.file}${t.symbol ? `#${t.symbol}` : ""}: 이미 있음. 기존으로 바꾸거나 다른 이름을 쓴다`);
      }
    }
  }
} else {
  const base = opt("--base") ?? review.match(/base_rev\W{0,4}([0-9a-f]{7,40})/)?.[1];
  const head = opt("--head") ?? "HEAD";
  if (!base) fail(`${featureDir}/${designName}에 base_rev가 없음 (--base로 지정 가능)`);

  const diff = git("diff", "--name-status", "-M", `${base}..${head}`);
  if (diff.status !== 0) fail(`git diff 실패: ${diff.stderr.trim()}`);
  const changed = diff.stdout.split("\n").filter(Boolean).map((row) => {
    const paths = row.split("\t").slice(1);
    paths.forEach(checkAssignment);
    return paths.at(-1);
  });

  const boundary = read(`${featureDir}/${boundaryName}`);
  const explained = new Set((boundary && table(boundary, "범위 밖 변경"))?.filter((r) => r[1] && r[1] !== "-").map((r) => r[0]));
  const listed = new Set(targets.map((t) => t.file));
  // 기능 기록과 에이전트 동기화가 만드는 파일은 대조하지 않는다.
  const generated = (f) => f.startsWith(`${featureDir}/`) || /^\.(codex|claude)\/agents\//.test(f);
  const approvedContract = read(`${featureDir}/API.openapi.yaml`) !== null;
  const companion = (f) =>
    isTest(f) ||
    /(^|\/)fixtures?\//.test(f) ||
    /(^|\/)playwright(\.[\w-]+)?\.config\.ts$/.test(f) ||
    f === "frontend/src/shared/api/index.ts" ||
    new RegExp(`^_workspace/reviews/${escape(slug)}-[^/]+/`).test(f) ||
    (approvedContract && f === "contracts/openapi.yaml");
  let companions = 0;

  for (const f of changed) {
    if (generated(f) || listed.has(f)) continue;
    if (companion(f) && !explained.has(f)) {
      companions++;
      continue;
    }
    if (explained.has(f)) warnings.push(`표 밖 변경(사유 있음): ${f}`);
    else errors.push(`표 밖 변경: ${f} — 되돌리거나 ${boundaryName}의 \`## 범위 밖 변경\` 표(파일 | 이유)에 사유를 적는다`);
  }

  // 새로 추가된 공개 선언. 테스트 파일은 보지 않는다.
  const declared = /^\+\s*(?:export\s+(?:default\s+)?(?:async\s+)?(?:function\*?|const|let|class|interface|type|enum)\s+(\w+)|public\s+(?:(?:static|final|abstract|sealed)\s+)*(?:(?:class|record|interface|enum)\s+(\w+)|[\w<>[\],.? ]+?\s+(\w+)\s*\())/;
  if (companions) notes.push(`동반 파일 ${companions}개는 표 대조에서 뺐다(테스트·픽스처·설정·export·계약·리뷰 보고서)`);
  const added = new Map();
  let file = null;
  for (const line of git("diff", "-U0", "-M", `${base}..${head}`).stdout.split("\n")) {
    if (line.startsWith("+++ ")) file = line.slice(4).replace(/^b\//, "");
    else if (file && !isTest(file) && !generated(file) && line.startsWith("+") && !line.startsWith("+++")) {
      const m = line.match(declared);
      const name = m && (m[1] || m[2] || m[3]);
      if (name) added.set(`${file}#${name}`, { file, name });
    }
  }
  // 파일 단위로 승인한 파일은 안의 심볼까지 승인한 것으로 본다. 스타일 파일의 export는 클래스 이름이라 공개 API가 아니다.
  const wholeFile = new Set(targets.filter((t) => !t.symbol).map((t) => t.file));
  const unlisted = new Map();
  for (const { file: f, name } of added.values()) {
    if (wholeFile.has(f) || f.endsWith(".css.ts")) continue;
    const before = git("show", `${base}:${f}`);
    if (before.status === 0 && hasSymbol(before.stdout, name)) continue; // 기존 심볼의 선언 줄이 바뀐 경우
    if (!targets.some((t) => t.file === f && t.symbol === name)) unlisted.set(f, [...(unlisted.get(f) ?? []), name]);
  }
  for (const [f, names] of unlisted) warnings.push(`표에 없는 새 공개 심볼 ${f}: ${names.join(", ")}`);
  for (const t of targets.filter((t) => t.kind === "신규")) {
    const after = git("show", `${head}:${t.file}`);
    if (after.status !== 0) warnings.push(`신규 파일이 생기지 않음: ${t.file}`);
    else if (t.symbol && !hasSymbol(after.stdout, t.symbol)) warnings.push(`신규 심볼이 생기지 않음: ${t.file}#${t.symbol}`);
  }
}

for (const n of notes) console.log(n);
for (const w of warnings) console.log(`경고: ${w}`);
for (const e of errors) console.error(`실패: ${e}`);
if (errors.length) process.exit(1);
console.log(`수정 대상 검사 통과 (${designMode ? "설계" : "diff"}, 대상 ${targets.length}개, 경고 ${warnings.length}건)`);
