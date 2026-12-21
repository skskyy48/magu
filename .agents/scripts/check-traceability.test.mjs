import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

test("Phase 0은 지정한 기능의 원문 인용과 AC 근거를 검사한다", (t) => {
  const root = mkdtempSync(join(tmpdir(), "brief-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const dir = join(root, "_workspace/features/sample");
  const scripts = join(root, ".agents/scripts");
  for (const path of [dir, scripts, join(root, "docs")]) mkdirSync(path, { recursive: true });
  for (const file of ["check-traceability.mjs", "feature-record.mjs", "traceability-legacy-baseline.json"])
    cpSync(new URL(file, import.meta.url), join(scripts, file));
  writeFileSync(join(scripts, "legacy-features.json"), JSON.stringify(["sample"]));
  writeFileSync(join(root, "docs/PRD.md"), "#### AC-001-01. 정렬");
  writeFileSync(join(dir, "BRIEF.md"), "이름순으로 보여줘");
  const run = (...args) => spawnSync(process.execPath, [join(scripts, "check-traceability.mjs"), ...args], { encoding: "utf8" });
  const item = { id: "sample-001", category: "UI", description: "정렬", test_steps: ["목록 확인"], Passes: false };
  const save = (basis) => writeFileSync(join(dir, "requirements.json"), JSON.stringify({
    feature: "sample", scope: "목록", items: [{ ...item, ac_ids: [], ...basis }], out_of_scope: [],
  }));
  save({ source: "없는 문장" });
  assert.equal(run().status, 0);
  assert.match(run("--brief", "sample").stderr, /sample-001.*source/);
  save({});
  assert.equal(run("--brief", "sample").status, 1);
  save({ source: "이름순으로 보여줘" });
  assert.equal(run("--brief", "sample").status, 0);
  save({ ac_ids: ["AC-001-01"] });
  assert.equal(run("--brief", "sample").status, 0);
  assert.equal(run("--brief", "missing").status, 1);
});
