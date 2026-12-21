// 저장소 루트에서 실행한다. 표는 stdout, 상세 로그는 stderr로 분리한다.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { receipt, requiredChecks } from "./feature-record.mjs";

const [rev, ...extra] = process.argv.slice(2);
const git = (...args) => execFileSync("git", args, { encoding: "utf8" });
const paths = ["frontend", "admin", "backend", "contracts"];
function checkCandidate() {
  if (extra.length || !/^[0-9a-f]{7,40}$/.test(rev))
    throw Error("구현 커밋 SHA 하나를 지정한다");
  git("merge-base", "--is-ancestor", rev, "HEAD");
  git("diff", "--quiet", rev, "--", ...paths);
  if (git("ls-files", "--others", "--exclude-standard", "--", ...paths)) throw Error("미추적 구현 파일 확인 필요");
}

checkCandidate();
rmSync(receipt, { force: true });
const table = ["## 필수 검사", "| 영역 | 명령 | 구현 커밋 | 판정 | 근거 |", "|---|---|---|---|---|"];
for (const [area, command] of Object.entries(requiredChecks)) {
  let proof;
  if (area === "backend") {
    const runner = fileURLToPath(new URL("gradle-test.py", import.meta.url));
    proof = execFileSync("python3", [runner, "--proof"], { cwd: area, encoding: "utf8", stdio: ["ignore", "pipe", 2] }).trim();
    if (!/^[0-9a-f]{64}$/.test(proof)) throw Error("backend 검사 근거 없음");
  } else {
    const [file, ...args] = command.split(" ");
    const start = Date.now();
    execFileSync(file, args, { cwd: area, stdio: ["ignore", 2, 2] });
    const report = "frontend/coverage/lcov.info";
    if (statSync(report).mtimeMs < start || !statSync(report).size) throw Error(area + " 새 테스트 결과 없음");
    proof = createHash("sha256").update(readFileSync(report)).digest("hex");
  }
  table.push(`| ${area} | ${command} | ${rev} | PASS | ${proof} |`);
}
checkCandidate();
const output = table.join("\n") + "\n";
writeFileSync(receipt, output);
process.stdout.write(output);
