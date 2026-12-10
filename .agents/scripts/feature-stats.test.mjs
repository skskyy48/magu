// feature-stats.mjs 테스트. 실행: node --test .agents/scripts/feature-stats.test.mjs
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";

const script = join(dirname(fileURLToPath(import.meta.url)), "feature-stats.mjs");
const dirs = [];
after(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })));

const git = (dir, ...a) => spawnSync("git", a, { cwd: dir, encoding: "utf8" });
const write = (dir, files) => {
  for (const [path, body] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), body);
  }
};
const commit = (dir, message) => {
  git(dir, "add", "-A");
  git(dir, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", message);
  return git(dir, "rev-parse", "HEAD").stdout.trim();
};
const run = (dir, ...a) => {
  const r = spawnSync(process.execPath, [script, "--root", dir, ...a], { encoding: "utf8" });
  return { code: r.status, out: r.stdout + r.stderr };
};

const requirements = (slug, items, outOfScope = []) =>
  JSON.stringify({ feature: slug, items: items.map(([id, basis]) => ({ id, description: id, ...basis })), out_of_scope: outOfScope });

// 규칙 도입 전 기능(old) → 규칙 커밋 → 도입 후 기능(new) → new를 고친 fix 커밋 → 관련 없는 fix 커밋
function history() {
  const dir = mkdtempSync(join(tmpdir(), "feature-stats-"));
  dirs.push(dir);
  git(dir, "init", "-q");
  write(dir, {
    "_workspace/features/old/requirements.json": requirements("old", [["old-001", {}], ["old-002", { ac_ids: ["AC-1"] }]]),
    "_workspace/features/old/DESIGN_REVIEW.md": "# 설계\n",
    "_workspace/features/old/BOUNDARY_REVIEW.md": "| 회차 | 판정 |\n|---|---|\n| 1 | FIX |\n| 2 | PASS |\n\nredo_count 0\n",
    "_workspace/features/old/INTEGRATION_REPORT.md": "| `old-001` | 통과 | 근거 |\n| `old-002` | 일부 확인 | 근거 |\n",
  });
  commit(dir, "feat(old): 이전 기능");
  write(dir, { ".agents/rule.md": "규칙\n" });
  const rule = commit(dir, "feat(harness): 규칙");
  write(dir, {
    "_workspace/features/new/requirements.json": requirements("new", [["new-001", { source: "요청" }]], ["재시도"]),
    "_workspace/features/new/DESIGN_REVIEW.md": "# 설계\n\n## 1회차 검토 (초안) · `CHANGES_REQUESTED`\n\n## 2회차 검토 · `APPROVED`\n\n## 수정 대상\n\n| 요구사항 ID | 파일#심볼 | 구분 | 이유 |\n|---|---|---|---|\n| new-001 | `a.ts` | 기존 | - |\n",
    "_workspace/features/new/BOUNDARY_REVIEW.md": "redo_count 1\n\n## 범위 밖 변경\n\n| 파일 | 이유 |\n|---|---|\n| `b.ts` | 공용 |\n",
    "_workspace/features/new/INTEGRATION_REPORT.md":
      "| `new-001` | 통과 | 근거, 테스트 FIX 1회 |\n\n[리뷰](../../reviews/r1/REVIEW_REPORT.md)\n\n## 수정 범위와 커버리지\n\n합계: 바뀐 실행 줄 10개 중 4개 덮임 (40%)\n",
  });
  commit(dir, "feat(new): 새 기능");
  write(dir, { "a.ts": "fix\n" });
  commit(dir, "fix(new): 새 기능의 결함 수정");
  write(dir, { "c.ts": "other\n" });
  commit(dir, "fix(other): 관련 없는 수정");
  return { dir, rule };
}

test("기능별 기록 지표와 머지 뒤 fix 커밋을 표로 낸다", () => {
  const { dir, rule } = history();
  const r = run(dir, "--era", `규칙 이후=${rule}`);
  assert.equal(r.code, 0, r.out);
  // | 기능 | 시기 | 요구사항 | 근거 | out_of_scope | 판정(통과/전체) | 설계 반려 | 경계 FIX | REDO | 테스트 FIX | 리뷰 | 범위 밖 | 커버리지 | 머지 뒤 fix |
  // 설계 반려는 `## N회차 검토 · CHANGES_REQUESTED` 제목 수다. 회차 제목이 없는 이전 형식은 `-`다.
  assert.match(r.out, /\| old \| 초기 \| 2 \| 1 \| 0 \| 1\/2 \| - \| 1 \| 0 \| 0 \| - \| - \| - \| 0 \|/);
  assert.match(r.out, /\| new \| 규칙 이후 \| 1 \| 1 \| 1 \| 1\/1 \| 1 \| 0 \| 1 \| 1 \| 있음 \| 1 \| 40% \| 1 \|/);
});

test("시기별 요약에 근거 비율, 한 번에 통과한 기능, 머지 뒤 fix를 합산한다", () => {
  const { dir, rule } = history();
  const r = run(dir, "--era", `규칙 이후=${rule}`);
  // | 시기 | 기능 | 요구사항 평균 | 근거 | 경계 한 번 통과 | 리뷰 기록 | 커버리지 기록 | 머지 뒤 fix |
  assert.match(r.out, /\| 초기 \| 1 \| 2\.0 \| 1\/2 \| 0\/1 \| - \| - \| 0 \|/);
  assert.match(r.out, /\| 규칙 이후 \| 1 \| 1\.0 \| 1\/1 \| 0\/1 \| 1\/1 \| 1\/1 \| 1 \|/);
});

test("--json은 기능별 원자료를 낸다", () => {
  const { dir, rule } = history();
  const r = run(dir, "--era", `규칙 이후=${rule}`, "--json");
  const rows = JSON.parse(r.out);
  assert.deepEqual(rows.find((x) => x.slug === "new").fixesAfterMerge, ["fix(new): 새 기능의 결함 수정"]);
});

test("설계 반려는 검토 기록 표와 상태 줄의 회차에서도 센다", () => {
  const { dir, rule } = history();
  write(dir, {
    "_workspace/features/tbl/requirements.json": requirements("tbl", [["tbl-001", { source: "요청" }]]),
    "_workspace/features/tbl/DESIGN_REVIEW.md":
      "# 설계\n\n현재 상태 `APPROVED` · 3회차 `CHANGES_REQUESTED → APPROVED`\n\n## 검토 기록\n\n| 회차 | 위치 | 의견 | 담당 | 판정 |\n|---|---|---|---|---|\n| 1 | API | a | api-designer | CHANGES_REQUESTED |\n| 1 | UI | b | ui-designer | CHANGES_REQUESTED |\n| 2 | DB | c | db-migrator | CHANGES_REQUESTED |\n",
    "_workspace/features/tbl/INTEGRATION_REPORT.md": "| `tbl-001` | 통과 | 근거 |\n",
  });
  commit(dir, "feat(tbl): 표 형식 기능");
  const tbl = JSON.parse(run(dir, "--era", `규칙 이후=${rule}`, "--json").out).find((x) => x.slug === "tbl");
  assert.equal(tbl.designChanges, 2);
});
