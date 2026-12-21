#!/usr/bin/env node
// 기능 기록(_workspace/features/<slug>/) 집계. 통합까지 끝난 기능의 기록에서 지표를 뽑아 기능별·하네스 시기별 표를 낸다.
// 시기는 기록이 처음 커밋된 시점에 들어 있던 하네스 변경으로 나눈다. 기본 시기는 아래 `eras`이고 `--era 이름=커밋`으로 바꿀 수 있다.
// 기록 형식이 시기마다 달라 이전 기능은 일부 지표가 `-`로 나온다. 표시용이라 종료 코드는 항상 0이다.
//   설계 반려 — `DESIGN_REVIEW.md`에서 `CHANGES_REQUESTED`를 받은 검토 회차 수. 기록 형식이 여럿이라 `## N회차` 제목,
//               `## 검토 기록` 표의 회차 열, 상태 줄의 `N회차 \`CHANGES_REQUESTED → APPROVED\``(N-1회 반려) 중 큰 값을 쓴다.
//               회차를 알 수 없는 이전 형식은 `-`다.
//   테스트 FIX — 통합 보고서 요구사항별 결과의 근거에 적은 `테스트 FIX N회`의 합.
//   머지 뒤 fix — 기록이 들어간 커밋 이후의 `fix` 커밋 중 scope나 메시지에 기능 slug가 있는 것. 파일이 겹치는지로 추정하지 않는다.
// 사용: node .agents/scripts/feature-stats.mjs [--era 이름=커밋 ...] [--json] [--root <저장소>]
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { rows as recordRows } from "./feature-record.mjs";

const args = process.argv.slice(2);
const opt = (name) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};
const root = opt("--root") ?? join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const git = (...a) => spawnSync("git", a, { cwd: root, encoding: "utf8", maxBuffer: 64 << 20 });
const read = (p) => (existsSync(join(root, p)) ? readFileSync(join(root, p), "utf8") : "");

// 하네스 시기. 앞에서부터 오래된 순서다.
const defaultEras = [];
const given = args.flatMap((a, i) => (args[i - 1] === "--era" ? [a.split("=")] : []));
const eras = (given.length ? given : defaultEras).filter(([, rev]) => git("cat-file", "-e", `${rev}^{commit}`).status === 0);
const isAncestor = (a, b) => git("merge-base", "--is-ancestor", a, b).status === 0;
const eraOf = (commit) => eras.filter(([, rev]) => isAncestor(rev, commit)).at(-1)?.[0] ?? "초기";

const section = (md, heading) => md.match(new RegExp(`^## ${heading}\\s*\\n([\\s\\S]*?)(?=^## |(?![\\s\\S]))`, "m"))?.[1] ?? null;
const tableRows = (text) =>
  text
    .split("\n")
    .filter((l) => l.startsWith("|"))
    .slice(2)
    .filter((l) => !l.includes("없음"));

function coverage(text) {
  let m = text.match(/실행 줄 (\d+)개 중 (\d+)개/);
  if (m) return Math.round((Number(m[2]) * 100) / Number(m[1]));
  m = text.match(/(\d+)\s*\/\s*(\d+)\s*줄?\s*[(,]\s*(\d+)(?:\.\d+)?%/) ?? text.match(/(\d+)%를 단위/);
  return m ? Number(m.at(-1) ?? m[1]) : null;
}

function fixesAfter(commit, slug) {
  const log = git("log", "--no-merges", "--format=%s%x00%b%x1e", `${commit}..HEAD`).stdout;
  const word = new RegExp(`(^|[^\\w-])${slug.replace(/[-]/g, "\\-")}([^\\w-]|$)`);
  return log
    .split("\x1e")
    .map((entry) => entry.trim().split("\x00"))
    .filter(([subject = "", body = ""]) => /^fix(\(|:)/.test(subject) && (word.test(subject) || word.test(body)))
    .map(([subject]) => subject);
}

const featuresDir = "_workspace/features";
const rows = [];
for (const slug of existsSync(join(root, featuresDir)) ? readdirSync(join(root, featuresDir)).sort() : []) {
  const dir = `${featuresDir}/${slug}`;
  const report = read(`${dir}/INTEGRATION_REPORT.md`);
  if (!report) continue;
  const commit = git("log", "--diff-filter=A", "--format=%H", "--", `${dir}/INTEGRATION_REPORT.md`).stdout.trim().split("\n").at(-1);
  let req = {};
  try {
    req = JSON.parse(read(`${dir}/requirements.json`) || "{}");
  } catch {}
  const items = req.items ?? [];
  const v2 = req.record_version === 2;
  const design = read(`${dir}/${v2 ? "DESIGN.md" : "DESIGN_REVIEW.md"}`);
  const boundary = v2 ? report : read(`${dir}/BOUNDARY_REVIEW.md`);
  const results = v2 ? section(report, "요구사항별 결과") ?? "" : report;
  const history = v2 ? section(report, "경계 검증") ?? "" : boundary;
  const scoped = /^## 수정 대상\s*$/m.test(design);
  const verdicts = [...results.matchAll(new RegExp(`^\\|\\s*\`?${slug}-\\d+\`?[^|]*\\|\\s*\\**(통과|일부 확인|실패|미실행|PASS|FAIL|PARTIAL)`, "gm"))].map((m) => m[1]);
  const outOfTable = section(boundary, "범위 밖 변경");
  const designChanges = (() => {
    const headings = design.split("\n").filter((l) => /^##+ .*회차/.test(l));
    const log = section(design, "검토 기록");
    const status = design.match(/(\d+)회차 `CHANGES_REQUESTED → APPROVED`/);
    if (!headings.length && log === null && !status) return null;
    const tableRounds = new Set(
      (log ?? "").split("\n").filter((l) => /^\|\s*\d+\s*\|.*CHANGES_REQUESTED\s*\|\s*$/.test(l)).map((l) => l.split("|")[1].trim()),
    );
    return Math.max(headings.filter((l) => l.includes("CHANGES_REQUESTED")).length, tableRounds.size, status ? Number(status[1]) - 1 : 0);
  })();
  rows.push({
    slug,
    era: commit ? eraOf(commit) : "초기",
    requirements: items.length,
    sourced: items.filter((i) => i.source || i.ac_ids?.length).length,
    outOfScope: (req.out_of_scope ?? []).length,
    verdicts: verdicts.length ? { pass: verdicts.filter((v) => v === "통과" || v === "PASS").length, total: verdicts.length } : null,
    designChanges,
    testFix: [...results.matchAll(/테스트 FIX (\d+)회/g)].reduce((sum, m) => sum + Number(m[1]), 0),
    boundaryFix: history.split("\n").filter((l) => l.startsWith("|") && l.split("|").some((c) => /^\**FIX\b/.test(c.trim()))).length,
    redo: Number(history.match(/redo_count\W{0,4}(\d+)/)?.[1] ?? 0),
    ...(v2 ? { lessons: recordRows(report, "교훈").length } : {}),
    review: v2 && req.review === "combined" ? /코드 판정: PASS/.test(section(report, "코드 리뷰") ?? "") : scoped ? /\]\([^)\s]*reviews\/[^)\s]+\/REVIEW_REPORT\.md\)/.test(report) : null,
    outOfTable: scoped && outOfTable !== null ? tableRows(outOfTable).length : null,
    coverage: coverage(report),
    coverageRecorded: scoped ? section(report, "수정 범위와 커버리지") !== null || coverage(report) !== null : null,
    fixesAfterMerge: commit ? fixesAfter(commit, slug) : [],
  });
}

if (args.includes("--json")) {
  console.log(JSON.stringify(rows, null, 2));
  process.exit(0);
}

const dash = (v, f = (x) => x) => (v === null || v === undefined ? "-" : f(v));
const ratio = (list, pick) => {
  const known = list.filter((r) => pick(r) !== null);
  return known.length ? `${known.filter(pick).length}/${known.length}` : "-";
};
const order = ["초기", ...eras.map(([name]) => name)];
const lines = [
  "## 기능별",
  "",
  "| 기능 | 시기 | 요구사항 | 근거 | out_of_scope | 판정(통과/전체) | 설계 반려 | 경계 FIX | REDO | 테스트 FIX | 리뷰 | 범위 밖 | 커버리지 | 머지 뒤 fix |",
  "|---|---|---|---|---|---|---|---|---|---|---|---|---|---|",
  ...rows
    .sort((a, b) => order.indexOf(a.era) - order.indexOf(b.era) || a.slug.localeCompare(b.slug))
    .map(
      (r) =>
        `| ${r.slug} | ${r.era} | ${r.requirements} | ${r.sourced} | ${r.outOfScope} | ${dash(r.verdicts, (v) => `${v.pass}/${v.total}`)} | ${dash(r.designChanges)} | ${r.boundaryFix} | ${r.redo} | ${r.testFix} | ${dash(r.review, (v) => (v ? "있음" : "없음"))} | ${dash(r.outOfTable)} | ${dash(r.coverage, (v) => `${v}%`)} | ${r.fixesAfterMerge.length} |`,
    ),
  "",
  "## 시기별",
  "",
  "| 시기 | 기능 | 요구사항 평균 | 근거 | 경계 한 번 통과 | 리뷰 기록 | 커버리지 기록 | 머지 뒤 fix |",
  "|---|---|---|---|---|---|---|---|",
];
for (const era of order) {
  const list = rows.filter((r) => r.era === era);
  if (!list.length) continue;
  const sum = (f) => list.reduce((s, r) => s + f(r), 0);
  lines.push(
    `| ${era} | ${list.length} | ${(sum((r) => r.requirements) / list.length).toFixed(1)} | ${sum((r) => r.sourced)}/${sum((r) => r.requirements)} | ${
      list.filter((r) => !r.boundaryFix && !r.redo).length
    }/${list.length} | ${ratio(list, (r) => r.review)} | ${ratio(list, (r) => r.coverageRecorded)} | ${sum((r) => r.fixesAfterMerge.length)} |`,
  );
}
lines.push("", "이전 형식의 기록은 판정·리뷰·커버리지를 읽지 못해 `-`로 나온다. 머지 뒤 fix는 scope나 메시지에 기능 slug가 있는 커밋만 센다.");
console.log(lines.join("\n"));
