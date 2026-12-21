// v2의 파일 선택과 표 해석을 추적·범위·통합 검사와 채점에서 공유한다.
import { existsSync, readFileSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
import { join } from "node:path";

export const reviewers = ["static-analyzer", "design-reviewer", "security-auditor", "code-reviewer"];
export function legacyFeatures(root) {
  const file = join(root, ".agents/scripts/legacy-features.json");
  return new Set(existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : []);
}

export function section(md, name) {
  const parts = md.split(/^## /m).slice(1).filter(s => s.split("\n", 1)[0].trim() === name);
  return parts.length === 1 ? parts[0].split("\n").slice(1).join("\n").trim() : "";
}
export function field(md, key) {
  const values = [...md.matchAll(new RegExp("^" + key + ":[ \\t]*(.+)$", "gm"))];
  return values.length === 1 ? values[0][1].trim() : "";
}
export function rows(md, name) {
  return section(md, name).split("\n").filter(line => line.trim().startsWith("|"))
    .slice(2).map(line => line.trim().replace(/^\||\|$/g, "").split("|").map(s => s.trim().replace(/^`|`$/g, "")));
}
const evidence = s => s && !/^(?:-|없음|미확인|미실행|TODO|N\/A)$/i.test(s);
export function verdicts(req, report, fail) {
  const results = new Map();
  const items = new Map(req.items.map(item => [item.id, item]));
  if (items.size !== req.items.length) fail("중복 요구사항 ID");
  for (const [id, verdict, proof] of rows(report, "요구사항별 결과")) {
    if (results.has(id)) fail("판정 중복: " + id);
    if (!items.has(id) || !["통과", "실패", "미실행", "일부 확인"].includes(verdict) || !evidence(proof))
      fail("판정 또는 근거 오류: " + id);
    if (items.get(id)?.Passes !== (verdict === "통과")) fail("판정과 Passes 불일치: " + id);
    results.set(id, verdict);
  }
  for (const id of items.keys()) if (!results.has(id)) fail("판정 누락: " + id);
  return results;
}

// 승인된 항목은 실제 수용 기준에 연결한다. 다른 기능의 절은 고정하지 않는다.
export function checkPrd(req, text, fail) {
  const criteria = new Map();
  for (const block of text.split(/(?=^#{1,6} )/m)) {
    const match = block.match(/^#### (AC-\d{3}-\d{2})\.[ \t]+(.+)$/m);
    if (!match) continue;
    const [, id, title] = match;
    const valid = !criteria.has(id) && !title.includes("(폐지)") && evidence(block.slice(match[0].length).trim());
    criteria.set(id, valid ? block.trim() : null);
  }
  const linked = new Map();
  for (const item of req.items) {
    if (item.retired) continue;
    if (!Array.isArray(item.ac_ids) || !item.ac_ids.length) {
      fail(item.id + " PRD 수용 기준 연결 누락");
      continue;
    }
    for (const id of item.ac_ids) {
      if (!criteria.get(id)) fail(item.id + " PRD 수용 기준 누락·중복·폐지: " + id);
      linked.set(id, criteria.get(id));
    }
  }
  return linked;
}

export function checkRequest(req, md, fail) {
  const request = section(md, "요청 원문");
  const brief = request + "\n" + section(md, "문답");
  if (!request) fail("요청 원문 누락");
  for (const item of req.items ?? []) {
    if (item.source === undefined && item.ac_ids?.length) continue;
    if (typeof item.source !== "string" || !item.source.trim() || !brief.includes(item.source))
      fail(item.id + " 원문과 source 불일치");
  }
}

export const specifications = { "api-designer": "API.openapi.yaml", "db-migrator": "DB.md", "ui-designer": "UI.md" };
export function checkDesign(req, md, fail, approved = true) {
  const roles = new Set(Array.isArray(req.required_roles) ? req.required_roles : []);
  if (!Array.isArray(req.items) || !req.items.length || req.record_version !== 2 || req.mode !== "Feature" || !["full", "combined"].includes(req.review) ||
      !Array.isArray(req.risks) || !["existing", "changed", "none"].includes(req.api) ||
      !Array.isArray(req.required_roles) || roles.size !== req.required_roles.length) {
    fail("버전·모드·위험·API·필수 역할 확인 필요");
    return;
  }
  const requireRole = name => { if (!roles.has(name)) fail(name + " 필수 역할 누락"); };
  if (req.review === "combined") {
    if (req.api !== "existing" || req.risks.length || roles.has("backend-impl")) fail("겸임 허용 범위 초과");
    requireRole("frontend-impl");
  } else {
    for (const role of [...reviewers, "feature-pm", "test-suite"]) requireRole(role);
  }
  if (req.api !== "none") requireRole("boundary-verifier");
  if (req.api === "changed") requireRole("api-designer");
  if (!roles.has("frontend-impl") && !roles.has("backend-impl")) fail("구현자 배정 없음");
  const owner = field(md, "설계 담당");
  if (!(owner === "leader" || (["api-designer", "ui-designer", "db-migrator"].includes(owner) && roles.has(owner))) ||
      !evidence(section(md, "설계 근거"))) fail("설계 담당 또는 설계 근거 누락");
  if (roles.has("frontend-impl") && !section(md, "참고 화면")) fail("참고 화면 누락");
  if (approved && (field(md, "상태") !== "APPROVED" || !field(md, "contract_rev") ||
      !/^[0-9a-f]{7,40}$/.test(field(md, "base_rev")) || !evidence(field(md, "승인 근거")))) fail("설계 승인 상태·버전·근거 누락");
  const targets = rows(md, "수정 대상");
  const tests = rows(md, "검증 책임");
  for (const { id } of req.items) {
    if (!targets.some(([key, file, kind]) => key === id && file && ["기존", "신규"].includes(kind))) fail("수정 대상 누락: " + id);
    if (!tests.some(([key, action, level]) => key === id && evidence(action) && evidence(level))) fail("검증 책임 누락: " + id);
  }
  for (const [, file = ""] of targets) {
    if (/^(frontend|admin)\//.test(file)) requireRole("frontend-impl");
    if (/^(backend\/|contracts\/openapi.yaml)/.test(file)) requireRole("backend-impl");
    if (file.startsWith("contracts/openapi.yaml")) requireRole("api-designer");
    if (file.startsWith("backend/src/main/resources/db/migration/")) requireRole("db-migrator");
  }
}

export const requiredChecks = {
  frontend: "pnpm test:coverage",
  backend: "./gradlew test --rerun --no-build-cache",
};
export const receipt = "backend/build/magu-feature-checks.md";

export function checkIntegration(req, report, fail) {
  if (!Array.isArray(req.required_roles)) { fail("필수 역할 누락"); return; }
  const results = rows(report, "역할별 결과");
  const passing = req.items.some(item => item.Passes);
  const checks = rows(report, "필수 검사");
  const rev = field(report, "implementation_rev");
  if (checks.length !== Object.keys(requiredChecks).length) fail("필수 검사 누락 또는 중복");
  for (const [area, command] of Object.entries(requiredChecks)) {
    const row = checks.find(([name]) => name === area);
    const [, cmd, sha, result, proof] = row ?? [];
    const valid = result === "PASS" ? /^[a-f0-9]{64}$/.test(proof) :
      !passing && ["FAIL", "미실행"].includes(result) && evidence(proof);
    if (row?.length !== 5 || cmd !== command || sha !== rev || !valid)
      fail("필수 검사 명령·후보·결과 확인 필요: " + area + " " + command);
  }
  for (const role of req.required_roles) {
    const matches = results.filter(([name]) => name === role);
    const [, verdict, proof] = matches[0] ?? [];
    if (matches.length !== 1 || !evidence(proof) || !["PASS", "FIX", "MANUAL", "INCOMPLETE"].includes(verdict) ||
        (passing && verdict !== "PASS")) fail("필수 역할 판정·근거 확인 필요: " + role);
  }
  for (const name of ["코드 리뷰", "미해결"]) if (!section(report, name)) fail(name + " 기록 누락");
  if (req.api !== "none") {
    const live = section(report, "실연동");
    const status = field(live, "실서버");
    if (!["PASS", "FAIL", "미실행", "일부 확인"].includes(status) || (passing && status !== "PASS") ||
        !evidence(field(live, "근거"))) fail("실연동 판정 또는 근거 누락");
    const last = rows(report, "경계 검증").at(-1);
    if (!last || (passing && last[1] !== "PASS")) fail("경계 검증 판정 누락 또는 미통과");
  }
  const review = section(report, "코드 리뷰");
  if (req.review === "full" && !/\]\(\.\.\/\.\.\/reviews\/[^/\s)]+\/REVIEW_REPORT\.md\)/.test(review))
    fail("코드 리뷰 보고서 링크 누락");
  if (req.review === "combined") {
    for (const fieldName of ["변경 함수", "호출자", "테스트 약화"]) {
      if (!evidence(field(review, fieldName))) fail("겸임 리뷰 근거 누락: " + fieldName);
    }
    if (field(review, "코드 판정") !== "PASS") fail("겸임 코드 리뷰 미통과");
  }
  if (!field(section(report, "수정 범위와 커버리지"), "테스트 약화")) fail("테스트 약화 점검 누락");
}

// 승인 커밋 자체를 보고서에 참조한다. 승인 파일 안에는 자기 커밋을 적지 않는다.
export function checkHistory(slug, req, design, report, git, read, fail, currentPrd) {
  const dir = "_workspace/features/" + slug + "/";
  const approval = field(report, "approval_rev");
  const implementation = field(report, "implementation_rev");
  const base = field(design, "base_rev");
  const commit = sha => /^[a-f0-9]{7,40}$/.test(sha) && git("cat-file", "-t", sha).stdout.trim() === "commit";
  const before = (a, b) => git("merge-base", "--is-ancestor", a, b).status === 0;
  const earlier = (a, b) => before(a, b) && !before(b, a);
  if (![base, approval, implementation].every(commit) || !before(base, approval) ||
      !earlier(approval, implementation) || !before(implementation, "HEAD") ||
      field(report, "contract_rev") !== field(design, "contract_rev")) {
    fail("승인·구현 커밋 순서 또는 계약 버전 오류");
    return;
  }
  if (git("diff", "--quiet", base, approval, "--", "frontend", "admin", "backend", "contracts").status !== 0)
    fail("승인 커밋에 구현 변경 포함");
  const approved = path => {
    const r = git("show", approval + ":" + dir + path);
    return r.status === 0 ? r.stdout : null;
  };
  const stable = data => ({ ...data, items: data.items.map(({ Passes, ...item }) => item) });
  const original = approved("requirements.json");
  if (!original || !isDeepStrictEqual(stable(JSON.parse(original)), stable(req))) fail("승인 뒤 요구사항 변경");
  for (const path of ["DESIGN.md", "UI.md", "API.openapi.yaml", "DB.md", "migration.sql"]) {
    if (approved(path) !== read(path)) fail("승인 뒤 설계 변경: " + path);
  }
  const linked = rev => checkPrd(req, git("show", rev + ":docs/PRD.md").stdout, fail);
  const approvedPrd = linked(approval);
  if (!isDeepStrictEqual(approvedPrd, linked(implementation)) ||
      (currentPrd && !isDeepStrictEqual(approvedPrd, currentPrd))) fail("승인 뒤 PRD 수용 기준 변경");
  const tdd = rows(report, "TDD 기록");
  for (const { id } of req.items) {
    if (!tdd.some(([key]) => key === id)) fail("TDD 기록 누락: " + id);
  }
  for (const [id, test, red = "", green = ""] of tdd) {
    const r = red.match(/\b[0-9a-f]{7,40}\b/)?.[0];
    const g = green.match(/\b[0-9a-f]{7,40}\b/)?.[0];
    const regression = red.startsWith("회귀 방지");
    if (!test || !req.items.some(item => item.id === id) || !commit(g) || !earlier(approval, g) || !before(g, implementation) ||
        (!regression && (!commit(r) || !earlier(approval, r) || !earlier(r, g)))) fail("TDD 커밋 순서 또는 항목 오류: " + id);
  }
}
