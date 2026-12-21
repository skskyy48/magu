#!/usr/bin/env node
// 요구사항 → 수용 기준 → 테스트 → 통합 판정의 추적을 검사한다.
// --brief <slug>를 주면 해당 기능의 DESIGN.md(이전 형식은 BRIEF.md) 원문 인용과 범위 밖 목록도 검사한다.
//   1. _workspace/features/<slug>/requirements.json의 형식과 ID
//   2. ac_ids가 docs/PRD.md의 AC를 가리키는지
//   3. 테스트 이름의 [요구사항 ID] 태그가 실제 항목을 가리키는지
//      태그는 test()/it()/describe() 제목이나 @DisplayName 안에 있을 때만 인정한다.
//      .skip/.todo/.fixme와 주석 속 태그는 세지 않는다.
//   4. Passes=true이거나 통합 보고서가 있는 기능의 항목에 태그된 테스트가 있는지
//   5. INTEGRATION_REPORT.md의 판정(통과)과 Passes가 일치하는지
// 뒤 기능이 동작을 걷어낸 항목은 원문을 두고 retired: { by: "<대체 요구사항 ID>", reason }을
// 더한다. 폐기 항목은 4의 태그 필수 검사에서 빠지고, by는 있는 요구사항 ID여야 한다.
// 이 검사는 ID 연결의 누락을 찾는 보조 검사다. 테스트의 유효성과 실행 성공은
// 테스트 실행 결과로 따로 확인한다.
// 사용: node .agents/scripts/check-traceability.mjs
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

import { checkIntegration, checkPrd, field, legacyFeatures, section, verdicts as recordVerdicts } from "./feature-record.mjs";

const root = process.argv.includes("--root") ? process.argv[process.argv.indexOf("--root") + 1] : join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const legacy = legacyFeatures(root);
const featuresDir = join(root, "_workspace", "features");
const testRoots = ["frontend/tests", "frontend/src", "admin/tests", "backend/src/test"];
const testFile = /(\.test\.[cm]?[jt]sx?|\.spec\.[cm]?[jt]sx?|\.stories\.[cm]?[jt]sx?|Test\.java)$/;
const errors = [];
const legacyBaseline = JSON.parse(readFileSync(
  new URL("./traceability-legacy-baseline.json", import.meta.url), "utf8",
));
let legacyIssues = 0;
const fail = (msg) => errors.push(msg);
const rel = (p) => relative(root, p);

// PRD의 수용 기준 ID
const prd = readFileSync(join(root, "docs", "PRD.md"), "utf8");
const acIds = new Set([...prd.matchAll(/^#### (AC-\d{3}-\d{2})\./gm)].map((m) => m[1]));

// 테스트 이름 안의 [id] 태그
const tagId = /\[([a-z0-9]+(?:-[a-z0-9]+)*-\d{3})\]/g;
const testTitle = /(?:\b(?:test|it|describe)(?:\.(?:only|serial|parallel|describe))*\(\s*|@DisplayName\(\s*)(["'`])((?:\\.|(?!\1)[^\\\n])*)\1/g;
function walk(dir, out = []) {
  if (!existsSync(dir)) return out;
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name.startsWith(".")) continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (testFile.test(name)) out.push(p);
  }
  return out;
}
const tags = new Map(); // id -> [file]
for (const file of testRoots.flatMap((d) => walk(join(root, d)))) {
  const code = readFileSync(file, "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
  for (const title of code.matchAll(testTitle)) {
    for (const m of title[2].matchAll(tagId)) {
      if (!tags.has(m[1])) tags.set(m[1], new Set());
      tags.get(m[1]).add(rel(file));
    }
  }
}

// 통합 보고서의 요구사항 행: | `id` | 판정 | ...
function reportVerdicts(file) {
  const verdicts = new Map();
  for (const line of readFileSync(file, "utf8").split("\n")) {
    const cells = line.split("|").map((c) => c.trim().replace(/`/g, ""));
    if (cells.length < 4) continue;
    if (/^[a-z0-9-]+-\d{3}$/.test(cells[1])) verdicts.set(cells[1], cells[2]);
  }
  return verdicts;
}

const known = new Set();
const features = existsSync(featuresDir) ? readdirSync(featuresDir).filter((d) => statSync(join(featuresDir, d)).isDirectory()) : [];
let itemCount = 0;
const retiredBy = []; // [위치, 대체 요구사항 ID]

const briefIndex = process.argv.indexOf("--brief");
const target = briefIndex >= 0 ? process.argv[briefIndex + 1] : undefined;
if (briefIndex >= 0 && (!features.includes(target) || !existsSync(join(featuresDir, target, "requirements.json"))))
  fail("--brief 대상 기능의 requirements.json이 없다");

for (const slug of features) {
  const dir = join(featuresDir, slug);
  const reqPath = join(dir, "requirements.json");
  if (!existsSync(reqPath)) {
    if (!legacy.has(slug)) fail(slug + ": requirements.json 누락");
    continue;
  }
  const where = rel(reqPath);
  const source = readFileSync(reqPath, "utf8");
  const firstError = errors.length;
  let req;
  try {
    req = JSON.parse(source);
  } catch (e) {
    fail(`${where}: JSON 파싱 실패 (${e.message})`);
    continue;
  }
  const v2 = req.record_version === 2;
  if (!v2 && (!legacy.has(slug) || req.record_version !== undefined || existsSync(join(dir, "DESIGN.md"))))
    fail(slug + ": 기록 버전 누락 또는 미지원");
  const checkBrief = v2 || slug === target;
  const briefName = v2 ? "DESIGN.md" : "BRIEF.md";
  const briefPath = join(dir, briefName);
  const raw = checkBrief && existsSync(briefPath) ? readFileSync(briefPath, "utf8") : "";
  const brief = v2 ? section(raw, "요청 원문") + "\n" + section(raw, "문답") : raw;
  if (checkBrief && !(v2 ? section(raw, "요청 원문") : brief.trim())) fail(slug + ": " + briefName + " 요청 원문 누락");
  if (req.feature !== slug) fail(`${where}: feature "${req.feature}"가 폴더명 "${slug}"와 다르다`);
  if (typeof req.scope !== "string" || !req.scope) fail(`${where}: scope가 없다`);
  if (!Array.isArray(req.items) || !req.items.length) {
    fail(`${where}: items가 비어 있다`);
    continue;
  }

  if (checkBrief && !Array.isArray(req.out_of_scope)) fail(`${where}: out_of_scope 배열이 없다`);
  const reportPath = join(dir, "INTEGRATION_REPORT.md");
  const verdicts = !existsSync(reportPath) ? null : v2
    ? recordVerdicts(req, readFileSync(reportPath, "utf8"), msg => fail(slug + ": " + msg))
    : reportVerdicts(reportPath);
  if (v2 && (verdicts || field(raw, "상태") === "APPROVED" || req.items.some(item => item.Passes)))
    checkPrd(req, prd, msg => fail(slug + ": " + msg));
  if (v2 && verdicts) checkIntegration(req, readFileSync(reportPath, "utf8"), msg => fail(slug + ": " + msg));

  for (const item of req.items) {
    itemCount++;
    const id = item.id;
    const at = `${where} ${id ?? "(id 없음)"}`;
    if (!new RegExp(`^${slug}-\\d{3}$`).test(id ?? "")) fail(`${at}: id는 ${slug}-NNN 형식이어야 한다`);
    if (known.has(id)) fail(`${at}: 중복 id`);
    known.add(id);
    for (const key of ["category", "description"]) if (typeof item[key] !== "string" || !item[key]) fail(`${at}: ${key}가 없다`);
    if (!Array.isArray(item.test_steps) || !item.test_steps.length) fail(`${at}: test_steps가 비어 있다`);
    if (typeof item.Passes !== "boolean") fail(`${at}: Passes는 불리언이어야 한다`);
    if (!Array.isArray(item.ac_ids)) fail(`${at}: ac_ids 배열이 없다 (PRD에 해당 AC가 없으면 빈 배열)`);
    else for (const ac of item.ac_ids) if (!acIds.has(ac)) fail(`${at}: ${ac}가 docs/PRD.md에 없다`);

    if (checkBrief && (item.source !== undefined || !item.ac_ids?.length) &&
        (typeof item.source !== "string" || !item.source.trim() || !brief.includes(item.source))) {
      fail(`${at}: ${briefName} 원문과 일치하는 source가 필요하다`);
    }
    const tested = tags.has(id);
    if (item.retired !== undefined) {
      const { by, reason } = item.retired ?? {};
      if (typeof by !== "string" || typeof reason !== "string" || !reason) fail(`${at}: retired에는 by와 reason이 있어야 한다`);
      else retiredBy.push([at, by]);
    } else if ((item.Passes || verdicts) && !tested) fail(`${at}: 테스트 이름에 [${id}] 태그가 없다`);
    if (item.Passes && !verdicts) fail(`${at}: Passes=true인데 INTEGRATION_REPORT.md가 없다`);
    if (verdicts && !v2) {
      const v = verdicts.get(id);
      if (v === undefined) fail(`${at}: INTEGRATION_REPORT.md에 판정 행이 없다`);
      else if ((v === "통과") !== item.Passes) fail(`${at}: 보고서 판정 "${v}"와 Passes=${item.Passes}가 맞지 않는다`);
    }
  }
  // Preserve the legacy reports without treating their findings as newly verified.
  // An edited requirement file or different diagnostics must satisfy the current checks.
  if (!checkBrief && Object.hasOwn(legacyBaseline, slug) && errors.length > firstError) {
    const fingerprint = createHash("sha256").update(source).update("\0")
      .update(errors.slice(firstError).join("\n")).digest("hex");
    if (fingerprint === legacyBaseline[slug]) {
      legacyIssues += errors.length - firstError;
      errors.length = firstError;
    }
  }
}

for (const [at, by] of retiredBy) {
  if (!known.has(by)) fail(`${at}: retired.by ${by}는 requirements.json에 없는 항목이다`);
}

for (const [id, files] of tags) {
  if (!known.has(id)) fail(`${[...files].join(", ")}: [${id}]는 requirements.json에 없는 항목이다`);
}

if (errors.length) {
  console.error(`추적 검사 실패 ${errors.length}건\n` + errors.map((e) => `- ${e}`).join("\n"));
  process.exit(1);
}
if (legacyIssues) console.warn(`이전 형식의 미해결 추적 진단 ${legacyIssues}건 (통합 기준과 일치)`);
console.log(`추적 검사 통과: 기능 ${features.length}개, 요구사항 ${itemCount}개, 태그된 요구사항 ${[...tags.keys()].filter((t) => known.has(t)).length}개`);
