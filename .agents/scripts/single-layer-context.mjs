// 선별 대상은 지침뿐이다. diff와 새 파일, 호출자, 테스트 근거는 별도로 확인한다.
import { readFileSync } from "node:fs";
import { section } from "./markdown-section.mjs";

const [role, area] = process.argv.slice(2);
if (!["work", "review"].includes(role) || (area && area !== "frontend-ui"))
  throw Error("single-layer-context.mjs work|review [frontend-ui]");

const read = file => readFileSync(new URL("../../" + file, import.meta.url), "utf8");
const parts = [read(".agents/CHANGE_CLASSIFICATION.md").trim()];
function include(file, ...headings) {
  const text = read(file);
  const other = text.split("\n").filter(line => line.startsWith("## ") && !headings.includes(line));
  parts.push(file + " · 추가 확인 가능 " + other.map(line => line.slice(3)).join(" / "),
    ...headings.map(heading => section(text, heading)));
}

if (role === "work") {
  include(".agents/PROTOCOL.md", "### 검증 근거 재사용");
  include(".agents/RUNTIME.md", "## 단일 영역 검토");
  if (area) include("docs/TESTING.md", "## 4. 화면 통합 테스트 작성", "## 8. 레드와 그린", "## 9. 기존 테스트");
} else {
  include(".agents/PROTOCOL.md", "## 결과 반환");
  include(".agents/CODE_SMELLS.md", "## 냄새 목록");
  if (area) include("frontend/AGENTS.md", "## 가독성과 재사용", "## 화면과 컴포넌트", "## 테스트와 검증");
}
console.log(parts.join("\n\n"));
