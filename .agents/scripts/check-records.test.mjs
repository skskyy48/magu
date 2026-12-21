// check-records.mjs 테스트. 실행: node --test .agents/scripts/check-records.test.mjs
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";

const script = join(dirname(fileURLToPath(import.meta.url)), "check-records.mjs");
const dirs = [];
after(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })));

const write = (dir, files) => {
  for (const [path, body] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), body);
  }
};
// 임시 저장소에 레드·그린 커밋과, HEAD에 들어가지 않는 곁가지 커밋을 만든다.
// 기록 본문의 {RED}, {GREEN}, {SIDE}는 각 커밋 SHA로 바꿔 쓴다.
const git = (dir, ...a) => spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...a], { cwd: dir, encoding: "utf8" }).stdout.trim();
const repo = (files) => {
  const dir = mkdtempSync(join(tmpdir(), "check-records-"));
  dirs.push(dir);
  git(dir, "init", "-q");
  git(dir, "commit", "-q", "--allow-empty", "-m", "red");
  const red = git(dir, "rev-parse", "--short", "HEAD");
  git(dir, "switch", "-q", "-c", "side");
  git(dir, "commit", "-q", "--allow-empty", "-m", "side");
  const side = git(dir, "rev-parse", "--short", "HEAD");
  git(dir, "switch", "-q", "-");
  git(dir, "commit", "-q", "--allow-empty", "-m", "green");
  const green = git(dir, "rev-parse", "--short", "HEAD");
  write(dir, { ".agents/scripts/legacy-features.json": JSON.stringify(["a", "old", "wip"]) });
  const fill = (body) => body.replaceAll("{RED}", red).replaceAll("{GREEN}", green).replaceAll("{SIDE}", side);
  write(dir, Object.fromEntries(Object.entries(files).map(([k, v]) => [k, fill(v)])));
  return dir;
};
const run = (dir) => {
  const r = spawnSync(process.execPath, [script, "--root", dir], { encoding: "utf8" });
  return { code: r.status, out: r.stdout + r.stderr };
};

const design = "# 설계 검토\n\n상태: APPROVED\n\n## 수정 대상\n\n| 요구사항 ID | 파일#심볼 | 구분 | 이유 |\n|---|---|---|---|\n| a-001 | `web/a.ts` | 기존 | - |\n";
const coverage = "## 수정 범위와 커버리지\n\n수정 대상 검사 통과 (diff, 대상 1개, 경고 0건)\n\n| 파일 | 바뀐 실행 줄 | 덮임 | 안 덮인 줄 |\n|---|---|---|---|\n| `web/a.ts` | 2 | 2 | - |\n";
const lessons = "## 교훈\n\n없음. 경계 검증과 코드 리뷰에서 고친 발견이 없다.\n";
const reviewLink = "코드 리뷰 `a-1234567` · **승인**. [리뷰 결과](../../reviews/a-1234567/REVIEW_REPORT.md)\n";
const brief = "# 인터뷰\n\n## 요청 원문\n\n홈에 공지 목록을 보여줘.\n\n## 문답\n\n| # | 질문 | 추천 답 | 사용자 답 |\n|---|---|---|---|\n| 1 | 게시된 공지만 보이면 되나요? | 게시된 공지만 최신순으로 보여 준다. | 응 |\n";
const feature = (slug, integration, extra = {}) => ({
  [`_workspace/features/${slug}/BRIEF.md`]: brief,
  [`_workspace/features/${slug}/DESIGN_REVIEW.md`]: design,
  [`_workspace/features/${slug}/INTEGRATION_REPORT.md`]: integration,
  ...extra,
});
const reviewFile = {
  "_workspace/reviews/a-1234567/REVIEW_REPORT.md": "# 리뷰\n\n리뷰어: static-analyzer, design-reviewer, security-auditor, code-reviewer\n",
  "_workspace/features/a/BOUNDARY_REVIEW.md":
    "# 경계 검증\n\n## TDD 기록\n\n| 요구사항 ID | 테스트 | 레드 리비전·실패 요약 | 그린 리비전 |\n|---|---|---|---|\n| `a-001` | `ATest` | `{RED}` 단언 실패 | `{GREEN}` |\n",
};

test("리뷰 보고서 링크와 커버리지 절이 있으면 통과한다", () => {
  const dir = repo(feature("a", `# 통합\n\n${reviewLink}\n${coverage}\n${lessons}`, reviewFile));
  const r = run(dir);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /기능 기록 검사 통과: 대상 1개/);
});

test("리뷰 보고서 링크가 없거나 가리키는 파일이 없으면 실패한다", () => {
  let r = run(repo(feature("a", `# 통합\n\n코드 리뷰는 리더 자체 검토로 대신했다.\n\n${coverage}\n${lessons}`)));
  assert.equal(r.code, 1);
  assert.match(r.out, /a: 코드 리뷰 보고서 링크가 없음/);

  r = run(repo(feature("a", `# 통합\n\n${reviewLink}\n${coverage}\n${lessons}`)));
  assert.equal(r.code, 1);
  assert.match(r.out, /a: 리뷰 보고서가 없음: _workspace\/reviews\/a-1234567\/REVIEW_REPORT\.md/);
});

test("수정 범위와 커버리지 절이 없거나 비어 있으면 실패한다", () => {
  let r = run(repo(feature("a", `# 통합\n\n${reviewLink}`, reviewFile)));
  assert.equal(r.code, 1);
  assert.match(r.out, /a: `## 수정 범위와 커버리지` 절이 없음/);

  r = run(repo(feature("a", `# 통합\n\n${reviewLink}\n## 수정 범위와 커버리지\n\n## 요구사항별 결과\n`, reviewFile)));
  assert.equal(r.code, 1);
  assert.match(r.out, /a: `## 수정 범위와 커버리지` 절이 비어 있음/);
});

test("수정 대상 표가 없는 이전 기능과 통합 전 기능은 검사하지 않는다", () => {
  const dir = repo({
    "_workspace/features/old/DESIGN_REVIEW.md": "# 설계 검토\n\n상태: APPROVED\n",
    "_workspace/features/old/INTEGRATION_REPORT.md": "# 통합\n",
    "_workspace/features/wip/DESIGN_REVIEW.md": design,
  });
  const r = run(dir);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /대상 0개/);
});

test("기준 파일에 적힌 항목만 예외로 두고 경고로 알린다", () => {
  const dir = repo({
    ...feature("a", "# 통합\n\n코드 리뷰는 리더 자체 검토로 대신했다.\n"),
    ".agents/scripts/records-baseline.json": JSON.stringify({ a: ["coverage"] }),
  });
  const r = run(dir);
  assert.equal(r.code, 1);
  assert.match(r.out, /경고: a: 기준 파일 예외 \(coverage\)/);
  assert.match(r.out, /a: 코드 리뷰 보고서 링크가 없음/);
  assert.doesNotMatch(r.out, /실패: a: `## 수정 범위와 커버리지`/);
});

const fullReview = {
  "_workspace/reviews/a-1234567/REVIEW_REPORT.md":
    "# 리뷰\n\n- 리뷰어: static-analyzer, design-reviewer, security-auditor, code-reviewer (병렬 검토 후 교차 검증)\n",
};
const tdd = (rows) =>
  `# 경계 검증\n\n## TDD 기록\n\n| 요구사항 ID | 테스트 | 레드 리비전·실패 요약 | 그린 리비전 |\n| --- | --- | --- | --- |\n${rows
    .map((r) => `| ${r.join(" | ")} |`)
    .join("\n")}\n\n## 범위 밖 변경\n`;
const integrated = (extra) => feature("a", `# 통합\n\n${reviewLink}\n${coverage}\n${lessons}`, { ...fullReview, ...extra });

test("리뷰어 네 명이 모두 있고 TDD 기록이 커밋 리비전이면 통과한다", () => {
  const r = run(
    repo(
      integrated({
        "_workspace/features/a/BOUNDARY_REVIEW.md": tdd([
          ["`a-001`", "`ATest`", "`{RED}`(+V21, 코드 변경 전). 단언 실패", "`{GREEN}`"],
          ["`a-002`", "`BTest`", "회귀 방지: 설계상 코드 변경이 없어 구현 전부터 통과. 임시 변이로 실패 확인", "`{GREEN}`"],
        ]),
      }),
    ),
  );
  assert.equal(r.code, 0, r.out);
});

test("리뷰 보고서에 빠진 리뷰어가 있으면 실패하고, 검토 미완료로 판정했으면 통과한다", () => {
  const single = { "_workspace/reviews/a-1234567/REVIEW_REPORT.md": "# 코드 리뷰 (code-reviewer 단독)\n\n## 최종 판정: 수정 권장\n" };
  let r = run(repo(feature("a", `# 통합\n\n${reviewLink}\n${coverage}\n${lessons}`, { ...reviewFile, ...single })));
  assert.equal(r.code, 1);
  assert.match(r.out, /a: 리뷰 보고서에 빠진 리뷰어: static-analyzer, design-reviewer, security-auditor/);

  const partial = { "_workspace/reviews/a-1234567/REVIEW_REPORT.md": "# 코드 리뷰 (code-reviewer 단독)\n\n## 최종 판정: 검토 미완료\n" };
  r = run(repo(feature("a", `# 통합\n\n${reviewLink}\n${coverage}\n${lessons}`, { ...reviewFile, ...partial })));
  assert.equal(r.code, 0, r.out);
});

test("TDD 기록의 레드·그린이 커밋이 아니면 실패한다", () => {
  const r = run(
    repo(
      integrated({
        "_workspace/features/a/BOUNDARY_REVIEW.md": tdd([
          ["`a-001`", "`ATest`", "`0031af0` + 테스트(V22 없음). 단언 실패", "`0031af0` + 작업 트리, 통과"],
          ["`a-002`", "`BTest`", "4/4 실패", "통과"],
        ]),
      }),
    ),
  );
  assert.equal(r.code, 1);
  assert.match(r.out, /a: TDD 기록 `a-001` 레드 리비전이 커밋이 아님/);
  assert.match(r.out, /a: TDD 기록 `a-001` 그린 리비전이 커밋이 아님/);
  assert.match(r.out, /a: TDD 기록 `a-002` 레드 리비전이 커밋이 아님/);
});

test("경계 검증 기록에 TDD 기록 표가 없으면 실패한다", () => {
  const r = run(repo(integrated({ "_workspace/features/a/BOUNDARY_REVIEW.md": "# 경계 검증\n\n## 판정 기록\n" })));
  assert.equal(r.code, 1);
  assert.match(r.out, /a: `BOUNDARY_REVIEW.md`에 `## TDD 기록` 표가 없음/);
});

test("TDD 기록의 리비전이 저장소에 없거나 HEAD 기록 밖의 커밋이면 실패한다", () => {
  const r = run(
    repo(
      integrated({
        "_workspace/features/a/BOUNDARY_REVIEW.md": tdd([
          ["`a-001`", "`ATest`", "`abcdef1` 단언 실패", "`{GREEN}`"],
          ["`a-002`", "`BTest`", "`{SIDE}` 단언 실패", "`{GREEN}`"],
        ]),
      }),
    ),
  );
  assert.equal(r.code, 1);
  assert.match(r.out, /a: TDD 기록 `a-001` 레드 리비전이 저장소에 없음: abcdef1/);
  assert.match(r.out, /a: TDD 기록 `a-002` 레드 커밋이 HEAD 기록에 없음: [0-9a-f]{7}/);
  assert.doesNotMatch(r.out, /그린/);
});

test("TDD 기록에 함께 적은 blob·트리 해시는 리비전으로 보지 않는다", () => {
  const dir = repo(integrated({}));
  const blob = spawnSync("git", ["hash-object", "-w", "--stdin"], { cwd: dir, input: "x", encoding: "utf8" }).stdout.trim();
  write(dir, {
    "_workspace/features/a/BOUNDARY_REVIEW.md": tdd([["`a-001`", "`ATest`", `\`${git(dir, "rev-parse", "HEAD~1")}\` 단언 실패`, `\`${git(dir, "rev-parse", "HEAD")}\`, 테스트 blob \`${blob}\` 일치`]]),
  });
  const r = run(dir);
  assert.equal(r.code, 0, r.out);
});

const lessonTable = (rows) =>
  `## 교훈\n\n| 발견 | 다시 생길까 | 형태 | 반영 위치 |\n|---|---|---|---|\n${rows.map((r) => `| ${r.join(" | ")} |`).join("\n")}\n`;
const withLessons = (section, extra = {}) => feature("a", `# 통합\n\n${reviewLink}\n${coverage}\n${section}`, { ...reviewFile, ...extra });

test("교훈 절이 없거나 비어 있으면 실패한다", () => {
  let r = run(repo(feature("a", `# 통합\n\n${reviewLink}\n${coverage}`, reviewFile)));
  assert.equal(r.code, 1);
  assert.match(r.out, /a: `## 교훈` 절이 없음/);

  r = run(repo(withLessons("## 교훈\n\n")));
  assert.equal(r.code, 1);
  assert.match(r.out, /a: `## 교훈` 절이 비어 있음/);
});

test("교훈 표의 검사·규칙 행은 저장소에 있는 반영 위치를 가리켜야 한다", () => {
  const rows = [
    ["목이 401 대신 200", "생긴다: 목을 손으로 쓴다", "검사", "`web/contract.ts`"],
    ["세션 전환 뒤 이전 응답 반영", "생긴다", "규칙", "`web/AGENTS.md#요청`"],
    ["오타", "안 생긴다: 한 번뿐인 실수", "없음", "-"],
  ];
  let r = run(repo(withLessons(lessonTable(rows), { "web/contract.ts": "", "web/AGENTS.md": "" })));
  assert.equal(r.code, 0, r.out);

  r = run(repo(withLessons(lessonTable(rows), { "web/AGENTS.md": "" })));
  assert.equal(r.code, 1);
  assert.match(r.out, /a: 교훈 "목이 401 대신 200"의 반영 위치가 저장소에 없음: web\/contract\.ts/);

  r = run(repo(withLessons(lessonTable([["목이 401 대신 200", "생긴다", "메모", "-"]]))));
  assert.equal(r.code, 1);
  assert.match(r.out, /a: 교훈 "목이 401 대신 200"의 형태가 검사·규칙·없음이 아님/);
});

test("기준 파일에 lessons를 적은 기능은 교훈 절을 요구하지 않는다", () => {
  const r = run(repo(feature("a", `# 통합\n\n${reviewLink}\n${coverage}`, {
    ...reviewFile,
    ".agents/scripts/records-baseline.json": JSON.stringify({ a: ["lessons"] }),
  })));
  assert.equal(r.code, 0, r.out);
});

const requirements = (...sources) => JSON.stringify({ feature: "a", items: sources.map((source, i) => ({ id: `a-00${i + 1}`, ...(source ? { source } : { ac_ids: ["AC-1"] }) })) });
const integratedReport = `# 통합\n\n${reviewLink}\n${coverage}\n${lessons}`;

test("요구사항의 source가 BRIEF.md의 요청 원문이나 문답에 그대로 있으면 통과한다", () => {
  const dir = repo(feature("a", integratedReport, {
    ...reviewFile,
    "_workspace/features/a/requirements.json": requirements("홈에 공지 목록을 보여줘.", "게시된 공지만   최신순으로 보여 준다.", null),
  }));
  const r = run(dir);
  assert.equal(r.code, 0, r.out);
});

test("BRIEF.md가 없으면 실패한다", () => {
  const files = feature("a", integratedReport, reviewFile);
  delete files["_workspace/features/a/BRIEF.md"];
  const r = run(repo(files));
  assert.equal(r.code, 1);
  assert.match(r.out, /a: `BRIEF.md`가 없음/);
});

test("요구사항의 source가 BRIEF.md에 없으면 실패한다", () => {
  const r = run(repo(feature("a", integratedReport, {
    ...reviewFile,
    "_workspace/features/a/requirements.json": requirements("홈에 공지 목록과 알림 배지를 보여줘."),
  })));
  assert.equal(r.code, 1);
  assert.match(r.out, /a: a-001의 source가 `BRIEF.md`에 없음: 홈에 공지 목록과 알림 배지를 보여줘\./);
});

test("기준 파일에 brief 예외가 있으면 BRIEF.md 누락을 경고로만 알린다", () => {
  const files = feature("a", integratedReport, { ...reviewFile, ".agents/scripts/records-baseline.json": JSON.stringify({ a: ["brief"] }) });
  delete files["_workspace/features/a/BRIEF.md"];
  const r = run(repo(files));
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /경고: a: 기준 파일 예외 \(brief\)/);
});

// 회고 2026-12-09 제안 3: 교훈 표에 "생긴다"고 적고 형태를 `없음`으로 둬 후속 과제로만 넘겼다.
test("교훈 행이 다시 생긴다고 판단했는데 형태가 없음이면 실패한다", () => {
  const recurring = "## 교훈\n\n| 발견 | 다시 생길까 | 형태 | 반영 위치 |\n|---|---|---|---|\n| live 스펙이 계약을 못 따라감 | 생긴다: 정기 실행이 없다 | 없음 | - |\n| 문구 오타 | 안 생긴다: 원인이 없다 | 없음 | - |\n";
  const r = run(repo(feature("a", `# 통합\n\n${reviewLink}\n${coverage}\n${recurring}`, reviewFile)));
  assert.equal(r.code, 1);
  assert.match(r.out, /a: 교훈 "live 스펙이 계약을 못 따라감"은 다시 생긴다고 판단했는데 형태가 없음/);
  assert.doesNotMatch(r.out, /문구 오타/);
});

// 회고 2026-12-09 제안 4: 화면을 만든 뒤에야 원하는 모습과 다름을 알아 머지 뒤 화면 수정이 이어졌다.
test("UI.md가 있는 기능은 내용이 있는 `## 참고 화면` 절이 있어야 한다", () => {
  let r = run(repo(feature("a", integratedReport, { ...reviewFile, "_workspace/features/a/UI.md": "# UI\n\n## 화면\n\n목록\n" })));
  assert.equal(r.code, 1);
  assert.match(r.out, /a: `UI.md`에 `## 참고 화면` 절이 없음/);

  r = run(repo(feature("a", integratedReport, { ...reviewFile, "_workspace/features/a/UI.md": "# UI\n\n## 참고 화면\n\n| 화면 | 따를 점 |\n|---|---|\n| 앱 A 목록 | 카드 간격 |\n" })));
  assert.equal(r.code, 0, r.out);

  r = run(repo(feature("a", integratedReport, { ...reviewFile, "_workspace/features/a/UI.md": "# UI\n\n## 참고 화면\n\n해당 없음: 화면을 바꾸지 않는다.\n" })));
  assert.equal(r.code, 0, r.out);
});
