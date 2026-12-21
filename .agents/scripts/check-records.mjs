#!/usr/bin/env node
// 통합까지 끝난 기능 기록이 풀스택 기능 스킬의 필수 단계를 남겼는지 검사한다.
// v2는 새 기능의 요청·승인·통합 단계를 구분한다. --mode Feature --slug <이름> [--stage requirements|design|integration] [--base <rev>]
// 이전 형식 대상: `DESIGN_REVIEW.md`에 `## 수정 대상` 표가 있고 `INTEGRATION_REPORT.md`가 있는 기능.
//   review   — 통합 보고서가 `_workspace/reviews/<review_id>/REVIEW_REPORT.md`를 링크하고 그 파일이 있다.
//   coverage — 통합 보고서에 내용이 있는 `## 수정 범위와 커버리지` 절이 있다.
//   reviewers — 리뷰 보고서에 네 리뷰어(static-analyzer, design-reviewer, security-auditor, code-reviewer)가 모두 있다.
//               일부만 돌렸으면 최종 판정이 `검토 미완료`여야 한다.
//   tdd      — `BOUNDARY_REVIEW.md`의 `## TDD 기록` 표에서 행마다 레드와 그린이 커밋 리비전을 가리킨다.
//               리비전 뒤에 `+`를 붙인 미커밋 변경과 `작업 트리`는 인정하지 않는다. 레드 칸이 `회귀 방지`로 시작하는
//               행(바꾸지 않는 동작의 회귀 테스트)은 레드 리비전을 요구하지 않는다. 적은 커밋은 저장소에 있고
//               HEAD 기록에 들어 있어야 한다. 기능 브랜치를 squash하거나 다시 써서 레드·그린 커밋이 사라지면 실패한다.
//               함께 적은 blob·트리 해시는 리비전으로 보지 않는다.
//   lessons  — 통합 보고서에 내용이 있는 `## 교훈` 절이 있다. 표(`발견 | 다시 생길까 | 형태 | 반영 위치`)를 쓰면 형태는
//               검사·규칙·없음 중 하나이고, 검사·규칙 행의 반영 위치는 저장소에 있는 파일이다. 다시 생긴다고 판단한 행은
//               형태가 `없음`일 수 없다. [교훈 남기기](../LESSONS.md)
//   reference — `UI.md`가 있는 기능은 내용이 있는 `## 참고 화면` 절을 둔다. 화면을 바꾸지 않으면 `해당 없음: <이유>`를 적는다.
//   brief    — Phase 0 인터뷰 기록 `BRIEF.md`가 있고, `requirements.json` 항목의 `source`가 모두 그 안에 글자 그대로 있다
//               (공백 차이는 무시). 에이전트가 쓴 파일끼리의 출처 일치만 보며, 사용자가 실제로 그렇게 말했는지는 증명하지 않는다.
// 이 검사 이전에 머지된 기능의 누락은 records-baseline.json에 `{ "<slug>": ["review", "coverage", "reviewers", "tdd", "lessons", "brief", "reference"] }`처럼 적어 경고로만 알린다.
// 사용: node .agents/scripts/check-records.mjs [--root <저장소>]
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";

import { criticalGaps } from "./review-checks.mjs";
import { checkDesign, checkHistory, checkIntegration, checkPrd, checkRequest, field, legacyFeatures, receipt, reviewers, rows as recordRows, specifications, verdicts } from "./feature-record.mjs";

const args = process.argv.slice(2);
const i = args.indexOf("--root");
const root = i >= 0 ? args[i + 1] : join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const featuresDir = join(root, "_workspace", "features");
const read = (p) => (existsSync(p) ? readFileSync(p, "utf8") : null);
const baseline = JSON.parse(read(join(root, ".agents", "scripts", "records-baseline.json")) ?? "{}");

// 절 본문에서 첫 표의 데이터 행을 셀 배열로 돌려준다.
// 보고서에서 `## <제목>` 절의 본문을 돌려준다. 절이 없으면 null이다.
const section = (md, title) => md.match(new RegExp(`^## ${title}\\s*\\n([\\s\\S]*?)(?=^## |(?![\\s\\S]))`, "m"))?.[1] ?? null;
function sectionRows(text) {
  const rows = [];
  for (const line of text.split("\n")) {
    if (!line.trim().startsWith("|")) {
      if (rows.length) break;
      continue;
    }
    const cells = line.trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim());
    if (!cells.every((c) => /^:?-+:?$/.test(c))) rows.push(cells);
  }
  return rows.slice(1);
}
// 커밋 SHA가 있고, 그 뒤에 미커밋 변경을 더한 표기(`abc1234` + 테스트)나 작업 트리 표기가 없어야 한다.
const committed = (cell) => /\b[0-9a-f]{7,40}\b/.test(cell) && !/[0-9a-f]{7,40}`?\s*\+|작업 트리|미커밋|working tree/i.test(cell);

// 리비전의 상태: 저장소에 없음(missing), commit이 아닌 객체(other), HEAD 기록 밖 커밋(unreachable), HEAD 기록 안 커밋(reachable).
const git = (...a) => spawnSync("git", a, { cwd: root, encoding: "utf8" });
const states = new Map();
function revState(sha) {
  if (!states.has(sha)) {
    const type = git("cat-file", "-t", sha);
    const state =
      type.status !== 0 ? "missing" : type.stdout.trim() !== "commit" ? "other" : git("merge-base", "--is-ancestor", sha, "HEAD").status === 0 ? "reachable" : "unreachable";
    states.set(sha, state);
  }
  return states.get(sha);
}
// 레드·그린 칸의 문제를 돌려준다. 문제가 없으면 null이다.
function revisionProblem(cell, label) {
  if (!committed(cell)) return `${label} 리비전이 커밋이 아님`;
  const revs = [...new Set(cell.match(/\b[0-9a-f]{7,40}\b/g))].map((sha) => [sha, revState(sha)]);
  const pick = (state) => revs.filter(([, s]) => s === state).map(([sha]) => sha).join(", ");
  if (pick("missing")) return `${label} 리비전이 저장소에 없음: ${pick("missing")}`;
  if (pick("unreachable")) return `${label} 커밋이 HEAD 기록에 없음: ${pick("unreachable")}. 기능 브랜치를 squash하거나 다시 쓰지 않는다`;
  if (!pick("reachable")) return `${label} 리비전이 커밋이 아님`;
  return null;
}

const errors = [];
const warnings = [];
let checked = 0;

const opt = key => args.includes(key) ? args[args.indexOf(key) + 1] : undefined;
const target = opt("--slug");
const base = opt("--base") ?? "HEAD";
const mode = opt("--mode");
const stage = opt("--stage") ?? (mode === "Feature" ? "integration" : undefined);
const legacy = legacyFeatures(root);
const folders = existsSync(featuresDir) ? readdirSync(featuresDir).sort() : [];
if ((mode === "Feature" || stage) && !folders.includes(target)) errors.push("Feature 기록 누락: " + (target ?? "slug"));
if (stage && !["requirements", "design", "integration"].includes(stage)) errors.push("잘못된 단계: " + stage);
const files = git("ls-tree", "-r", "--name-only", base, "--", "_workspace/features");
if (files.status !== 0) errors.push("기준 커밋 확인 실패: " + base);
for (const path of files.stdout.split("\n")) {
  if (/\/(requirements.json|DESIGN.md|DESIGN_REVIEW.md|INTEGRATION_REPORT.md|BRIEF.md|BOUNDARY_REVIEW.md)$/.test(path) &&
      !existsSync(join(root, path))) errors.push("기록 삭제: " + path);
}
const code = ["frontend", "admin", "backend", "contracts"];
const changes = new Set([
  ...git("diff", "--name-only", base, "--", ...code).stdout.split("\n"),
  ...git("ls-files", "--others", "--exclude-standard", "--", ...code).stdout.split("\n"),
].filter(Boolean));

for (const slug of folders) {
  const dir = join(featuresDir, slug);
  const get = name => read(join(dir, name));
  const fail = msg => errors.push(slug + ": " + msg);
  let req;
  try { req = JSON.parse(get("requirements.json") ?? "{}"); }
  catch { fail("requirements.json 형식 오류"); continue; }
  const v2 = req.record_version === 2;
  const design = get(v2 ? "DESIGN.md" : "DESIGN_REVIEW.md");
  const report = get("INTEGRATION_REPORT.md");
  if (v2) {
    checked++;
    if (req.feature !== slug || !Array.isArray(req.items) || !req.items.length || !Array.isArray(req.out_of_scope) ||
        !Array.isArray(req.required_roles) || req.mode !== "Feature") {
      fail("요구사항·모드·필수 역할 오류"); continue;
    }
    if (req.review === "combined" && !args.includes("--trial")) fail("겸임은 격리 시험에서만 허용");
    checkRequest(req, design ?? "", fail);
    const current = slug === target ? stage : undefined;
    const touched = recordRows(design ?? "", "수정 대상").some(([, path]) => changes.has(path?.split("#")[0]));
    const integrated = current === "integration" || report !== null || touched || req.items.some(item => item.Passes);
    let currentPrd;
    if (current === "design" || integrated || field(design ?? "", "상태") === "APPROVED") {
      checkDesign(req, design ?? "", fail);
      currentPrd = checkPrd(req, read(join(root, "docs/PRD.md")) ?? "", fail);
      for (const [role, name] of Object.entries(specifications)) {
        if (req.required_roles.includes(role) && !get(name)?.trim()) fail(role + " 설계 누락: " + name);
      }
    }
    if (!integrated) continue;
    if (!report || !design) { fail("DESIGN.md 또는 INTEGRATION_REPORT.md 누락"); continue; }
    verdicts(req, report, fail);
    checkIntegration(req, report, fail);
    if (current === "integration" && req.items.some(item => item.Passes)) {
      const local = read(join(root, receipt));
      if (!local || section(report, "필수 검사")?.trim() !== section(local, "필수 검사")?.trim())
        fail("필수 검사 실행 결과 불일치: run-feature-checks.mjs로 같은 후보를 확인한다");
    }
    // 이전에 병합된 기능이 나중 기능의 PRD 변경까지 고정하지 않도록 한다.
    const active = current === "integration" || !files.stdout.split("\n").includes(`_workspace/features/${slug}/INTEGRATION_REPORT.md`);
    checkHistory(slug, req, design, report, git, get, fail, active ? currentPrd : undefined);
    const head = field(report, "implementation_rev");
    if (/^[0-9a-f]{7,40}$/.test(head)) {
      if (current === "integration" && (git("diff", "--quiet", head, "--", ...code).status !== 0 ||
          git("ls-files", "--others", "--exclude-standard", "--", ...code).stdout.trim())) fail("구현 후보 뒤 후속 변경 재검증 필요");
      const scope = spawnSync(process.execPath, [join(dirname(fileURLToPath(import.meta.url)), "check-scope.mjs"),
        slug, "--roles", "--head", head, "--root", root], { encoding: "utf8" });
      if (scope.status !== 0) fail("수정 범위 오류: " + scope.stderr.trim());
    }
  } else {
    if (!legacy.has(slug) || req.record_version !== undefined || get("DESIGN.md") !== null) {
      fail("기록 버전 누락 또는 미지원"); continue;
    }
    if (!design || !report || !/^## 수정 대상\s*$/m.test(design)) continue;
    checked++;
  }
  const exempt = new Set(v2 ? [] : baseline[slug] ?? []);
  if (exempt.size) warnings.push(`${slug}: 기준 파일 예외 (${[...exempt].join(", ")})`);
  const problem = (kind, msg) => {
    if (!exempt.has(kind)) errors.push(`${slug}: ${msg}`);
  };

  const links = [...report.matchAll(/\]\(([^)\s]*reviews\/[^)\s]+\/REVIEW_REPORT\.md)\)/g)].map((m) => normalize(join("_workspace", "features", slug, m[1])));
  if (!links.length && !(v2 && req.review === "combined")) problem("review", "코드 리뷰 보고서 링크가 없음. `_workspace/reviews/<review_id>/REVIEW_REPORT.md`를 링크한다");
  for (const link of links) if (!existsSync(join(root, link))) problem("review", `리뷰 보고서가 없음: ${link}`);

  for (const link of links) {
    const text = read(join(root, link));
    if (text === null) continue;
    if (/검토 미완료/.test(text)) {
      if (v2 && req.items.some(item => item.Passes)) fail("검토 미완료 상태로 통과 판정");
      continue;
    }
    if (v2 && Array.isArray(req.risks) && req.risks.includes("Critical") && req.items.some(item => item.Passes)) {
      const head = field(report, "implementation_rev");
      const baseRev = field(design, "base_rev");
      if (!/^[a-f0-9]{7,40}$/.test(head) || !/^[a-f0-9]{7,40}$/.test(baseRev)) continue;
      const diff = git("diff", "--no-renames", "--name-only", "-z", baseRev, head, "--");
      if (diff.status !== 0) { fail("고위험 검사 변경 범위 확인 실패"); continue; }
      const areas = diff.stdout.split("\0").map(path => path.split("/")[0]);
      const head_sha = git("rev-parse", head + "^{commit}").stdout.trim();
      const gaps = criticalGaps({ mode: "commit", head_sha, areas }, text);
      if (gaps.length) fail("고위험 검사 미완료: " + gaps.join(", "));
    }
    const missing = reviewers.filter((name) => !text.includes(name));
    if (missing.length) problem("reviewers", `리뷰 보고서에 빠진 리뷰어: ${missing.join(", ")}. 네 리뷰어를 모두 돌리거나 최종 판정을 \`검토 미완료\`로 둔다`);
  }

  const boundary = v2 ? report : get("BOUNDARY_REVIEW.md");
  const tddSection = boundary ? section(boundary, "TDD 기록") : null;
  const rows = tddSection === null ? null : sectionRows(tddSection);
  if (!rows?.length) problem("tdd", "`BOUNDARY_REVIEW.md`에 `## TDD 기록` 표가 없음");
  for (const [id, , red = "", green = ""] of rows ?? []) {
    const redProblem = /^회귀 방지/.test(red) ? null : revisionProblem(red, "레드");
    const greenProblem = revisionProblem(green, "그린");
    if (redProblem) problem("tdd", `TDD 기록 ${id} ${redProblem}${redProblem.endsWith("아님") ? ". 실패하는 테스트를 커밋하고 그 SHA를 적는다" : ""}`);
    if (greenProblem) problem("tdd", `TDD 기록 ${id} ${greenProblem}${greenProblem.endsWith("아님") ? ". 통과한 구현을 커밋하고 그 SHA를 적는다" : ""}`);
  }

  const lessons = section(report, "교훈");
  if (lessons === null) problem("lessons", "`## 교훈` 절이 없음. 고친 발견마다 다시 생길지 판단해 검사·규칙·없음으로 적거나, 고친 발견이 없으면 `없음`과 이유를 적는다");
  else if (!lessons.trim()) problem("lessons", "`## 교훈` 절이 비어 있음");
  for (const [finding, recurs = "", form = "", place = ""] of lessons ? sectionRows(lessons) : []) {
    if (!["검사", "규칙", "없음"].includes(form)) {
      problem("lessons", `교훈 "${finding}"의 형태가 검사·규칙·없음이 아님: ${form}`);
      continue;
    }
    if (form === "없음") {
      if (/^생긴다/.test(recurs)) problem("lessons", `교훈 "${finding}"은 다시 생긴다고 판단했는데 형태가 없음. 검사나 규칙으로 남기거나, 이미 막는 검사가 있으면 "안 생긴다"와 그 검사를 적는다`);
      continue;
    }
    const paths = [...place.matchAll(/`([^`#]+)(?:#[^`]*)?`/g)].map((m) => m[1]);
    if (!paths.length) problem("lessons", `교훈 "${finding}"의 반영 위치가 없음. 고친 검사나 규칙 파일 경로를 적는다`);
    for (const path of paths) if (!existsSync(join(root, path))) problem("lessons", `교훈 "${finding}"의 반영 위치가 저장소에 없음: ${path}`);
  }

  const brief = get("BRIEF.md");
  if (!v2 && brief === null) problem("brief", "`BRIEF.md`가 없음. Phase 0 인터뷰의 요청 원문과 문답을 남긴다");
  else if (!v2) {
    const flat = (text) => text.replace(/\s+/g, " ").trim();
    const briefText = flat(brief);
    let items = [];
    try {
      items = JSON.parse(read(join(dir, "requirements.json")) ?? "{}").items ?? [];
    } catch {
      // 형식 오류는 check-traceability.mjs가 알린다.
    }
    for (const { id, source } of items) {
      if (typeof source === "string" && source.trim() && !briefText.includes(flat(source))) problem("brief", `${id}의 source가 \`BRIEF.md\`에 없음: ${source}`);
    }
  }

  const ui = read(join(dir, "UI.md"));
  if (ui !== null) {
    const references = section(ui, "참고 화면");
    if (references === null) problem("reference", "`UI.md`에 `## 참고 화면` 절이 없음. 설계 전에 고른 참고 화면과 따를 점을 적거나, 화면을 바꾸지 않으면 `해당 없음: <이유>`를 적는다");
    else if (!references.trim()) problem("reference", "`UI.md`의 `## 참고 화면` 절이 비어 있음");
  }

  const coverage = section(report, "수정 범위와 커버리지");
  if (coverage === null) problem("coverage", "`## 수정 범위와 커버리지` 절이 없음. 수정 대상 검사 결과와 바뀐 줄 커버리지 표를 붙인다");
  else if (!coverage.trim()) problem("coverage", "`## 수정 범위와 커버리지` 절이 비어 있음");
}

for (const w of warnings) console.log(`경고: ${w}`);
for (const e of errors) console.error(`실패: ${e}`);
if (errors.length) { console.error(`기능 기록 검사 실패: 대상 ${checked}개`); process.exit(1); }
console.log(`기능 기록 검사 통과: 대상 ${checked}개, 예외 ${warnings.length}개`);
