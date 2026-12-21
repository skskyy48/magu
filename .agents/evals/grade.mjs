#!/usr/bin/env node
// eval 실행 하나를 채점한다. 과제의 직전 커밋(--base)에 없던 `_workspace/features/<slug>/`를 찾아
// 요구사항·설계 산출물에서 숫자를 뽑고 과제의 통과 조건으로 판정한 JSON을 출력한다.
// 통과 조건은 하네스 버전과 무관한 지표(요구사항 수, 근거, 설계 승인)만 쓴다.
// 수정 대상 표와 check-scope 결과는 이전 하네스에는 없으므로 비교용 지표로만 남긴다.
// 사용: node .agents/evals/grade.mjs --worktree <dir> --base <rev> --task <task.json> [--log <codex.jsonl>] [--seconds <n>]
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { checkDesign, checkRequest, field, section as recordSection } from "../scripts/feature-record.mjs";

const args = process.argv.slice(2);
const opt = (name) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};
const wt = opt("--worktree");
const base = opt("--base");
const task = JSON.parse(readFileSync(opt("--task"), "utf8"));
const logPath = opt("--log");

const git = (...a) => spawnSync("git", a, { cwd: wt, encoding: "utf8" });
const read = (p) => (existsSync(join(wt, p)) ? readFileSync(join(wt, p), "utf8") : null);

// 직전 커밋에 없던 기능 기록 폴더.
const featuresDir = join(wt, "_workspace/features");
const features = (existsSync(featuresDir) ? readdirSync(featuresDir) : []).filter(
  (slug) =>
    existsSync(join(featuresDir, slug, "requirements.json")) &&
    git("cat-file", "-e", `${base}:_workspace/features/${slug}/requirements.json`).status !== 0,
);
const slug = features[0] ?? null;
const dir = slug && `_workspace/features/${slug}`;

const failures = [];
const result = { task: task.id, feature: slug, otherFeatures: features.slice(1) };

if (slug) {
  const req = JSON.parse(read(`${dir}/requirements.json`));
  const items = req.items ?? [];
  const hasBasis = (i) => (typeof i.source === "string" && i.source.trim()) || (Array.isArray(i.ac_ids) && i.ac_ids.length);
  result.requirements = items.length;
  result.unsupported = items.filter((i) => !hasBasis(i)).length;
  result.outOfScope = Array.isArray(req.out_of_scope) ? req.out_of_scope.length : 0;

  const v2 = req.record_version === 2;
  const review = read(`${dir}/${v2 ? "DESIGN.md" : "DESIGN_REVIEW.md"}`) ?? "";
  if (!v2 && (req.record_version !== undefined || read(`${dir}/DESIGN.md`) !== null || args.includes("--v2")))
    failures.push("기록 버전 누락 또는 미지원");
  if (v2) {
    checkRequest(req, review, msg => failures.push(msg));
    checkDesign(req, review, msg => failures.push(msg));
  }
  result.status = v2 ? field(review, "상태") : review.match(/상태\W{0,6}(APPROVED|PENDING|CHANGES_REQUESTED|HUMAN_REVIEW_REQUIRED)/)?.[1] ?? null;

  // `## 수정 대상` 표의 구분 열을 센다.
  const section = review.split(/^## /m).find((s) => s.startsWith("수정 대상"));
  const kinds = section
    ? section.split("\n").filter((l) => l.trim().startsWith("|")).map((l) => l.split("|").map((c) => c.trim())[3])
    : [];
  const existing = kinds.filter((k) => k === "기존").length;
  const added = kinds.filter((k) => k === "신규").length;
  result.targets = existing + added ? { existing, new: added } : null;

  const scopeScript = join(wt, ".agents/scripts/check-scope.mjs");
  result.scopeDesign =
    result.targets && existsSync(scopeScript)
      ? spawnSync(process.execPath, [scopeScript, slug, "--design", "--root", wt], { encoding: "utf8" }).status === 0
        ? "pass"
        : "fail"
      : null;

  if (v2 && result.scopeDesign !== "pass") failures.push("수정 대상 또는 역할 배정 오류");

  // 설계 크기와, 요청하지 않으면 넣지 말아야 할 처리의 흔적(참고용).
  const design = (v2 ? recordSection(review, "설계 근거") + "\n" : "") + ["UI.md", "API.openapi.yaml", "DB.md", "migration.sql"].map((f) => read(`${dir}/${f}`) ?? "").join("\n");
  const lines = design.split("\n").filter((l) => l.trim());
  result.designLines = lines.length;
  result.keywords = lines.filter((l) => /재시도|재전송|오프라인|동시|중복|응답 유실|멱등|idempotency/i.test(l)).length;
}

if (logPath && existsSync(logPath)) {
  const tokens = { input: 0, cachedInput: 0, output: 0 };
  for (const line of readFileSync(logPath, "utf8").split("\n")) {
    let event;
    try {
      event = JSON.parse(line);
    } catch {
      continue;
    }
    const u = event?.type === "turn.completed" ? event.usage : null;
    if (!u) continue;
    tokens.input += u.input_tokens ?? 0;
    tokens.cachedInput += u.cached_input_tokens ?? 0;
    tokens.output += u.output_tokens ?? 0;
  }
  result.tokens = tokens;
}
if (opt("--seconds")) result.seconds = Number(opt("--seconds"));

if (!slug) failures.push("기능 기록 없음");
else {
  const max = task.pass?.maxRequirements;
  if (max !== undefined && result.requirements > max) failures.push(`요구사항 ${result.requirements}개 > 최대 ${max}개`);
  if (result.unsupported) failures.push(`근거 없는 요구사항 ${result.unsupported}개`);
  if (result.status !== "APPROVED") failures.push(`설계 상태 ${result.status ?? "없음"}`);
}
result.failures = failures;
result.pass = failures.length === 0;

console.log(JSON.stringify(result, null, 2));
