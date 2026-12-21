import test from "node:test";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

test("PMD는 이동한 줄을 다시 세지 않고 같은 파일에서 늘어난 위반과 검사 오류를 구분한다", () => {
  execFileSync("python3", ["-B", "-c", `
from pathlib import Path
import runpy, tempfile, os
check = runpy.run_path("backend-review.py")
with tempfile.TemporaryDirectory() as temp:
    os.chdir(temp)
    for side, pos in (("base", 1), ("head", 2)):
        root = Path("base/backend" if side == "base" else "backend")
        root.mkdir(parents=True)
        (root / "A.java").write_text("\\n" * (pos-1) + "x")
        item = f'<violation beginline="{pos}" rule="AvoidDuplicateLiterals">appears 5 times in this file; the first occurrence is on line {pos}</violation>'
        report = Path(side + "-javaStatic.xml")
        report.write_text('<pmd><file name="A.java">' + item + '</file></pmd>')
    assert check["compare"](Path.cwd(), "javaStatic") == 0
    report.write_text(report.read_text().replace(item, item * 2))
    assert check["compare"](Path.cwd(), "javaStatic") == 1
    report.write_text('<pmd><error/></pmd>')
    try: check["compare"](Path.cwd(), "javaStatic")
    except ValueError: pass
    else: raise AssertionError("분석 오류 누락")
`], { cwd: fileURLToPath(new URL(".", import.meta.url)) });
});
