# 프로젝트 작업 규칙

<서비스의 목적, 핵심 사용자와 대표 흐름을 적는다.>

[제품 개요](docs/PRODUCT_OVERVIEW.md) · [PRD](docs/PRD.md) · [아키텍처와 기술 스택](docs/ARCHITECTURE.md) · [디자인 시스템](docs/DESIGN_SYSTEM.md) · [테스트 기준](docs/TESTING.md)

## 프로젝트 구조

- Next.js 웹은 [프런트엔드 규칙](frontend/AGENTS.md), Java 21 · Spring Boot · PostgreSQL은 [백엔드 규칙](backend/AGENTS.md)을 먼저 읽는다. 공용 계약은 `contracts/openapi.yaml`이다.
- `_workspace/features/<slug>/`에 기능별 요구사항, 설계 승인과 검증을 남긴다. [기록 규칙](_workspace/AGENTS.md) · [이전 형식 예제](examples/game-detail/)

## 작업 원칙

- 전제와 완료 기준을 알리고 결과가 크게 갈리는 결정만 구현 전에 확인한다. 요청과 관련된 부분만 기존 방식으로 바꾸고 테스트와 실제 사용 흐름을 확인한다.
- 제품 코드를 고치기 전에 [공통 분류표](.agents/CHANGE_CLASSIFICATION.md)로 범위·위험과 검토 방식을 정하고 스킬 이름과 이유를 한 줄로 알린다. Quick·Standard는 [단일 영역 변경](.agents/skills/single-layer-change/SKILL.md) 1절부터, Feature는 [풀스택 기능](.agents/skills/fullstack-feature/SKILL.md)부터 시작한다. 조사만 할 때는 수정으로 넘어갈 때 고른다. 인계 전 범위가 달라졌으면 재분류한다.
- 머지 뒤 결함은 `fix(<기능 slug>):`로 커밋하고 [교훈](.agents/LESSONS.md)을 검토해 재발 가능하면 검사나 모듈 규칙으로 남긴다.

## 테스트 권장 구성

Vitest는 웹 단위, Playwright와 MSW는 모바일·데스크톱 화면과 실패·복구 흐름을 확인한다. JUnit Jupiter는 도메인 단위, Spring Boot Test는 API, Testcontainers PostgreSQL은 마이그레이션·저장·조회를 확인한다. 실제 서버·실기기와 모의 환경의 결과를 구분한다.

### TDD

기능과 버그 수정은 작은 동작별로 PRD 수용 기준이나 공용 UI 동작을 테스트로 먼저 작성한다. 구현 전 기대한 이유로 실패하는지 확인하고 최소 구현 후 같은 테스트를 통과시킨다. 정리 후 관련 테스트를 다시 돌린다. [레드 인정과 예외](docs/TESTING.md#8-레드와-그린)

신규 Feature는 버전 2의 `requirements.json`, `DESIGN.md`, `INTEGRATION_REPORT.md`를 쓴다. 활성 요구사항의 `ac_ids`를 PRD에 연결하고 테스트 제목 한 줄에 `[요구사항 ID]`를 넣는다(Java는 `@DisplayName`). `node .agents/scripts/check-traceability.mjs`는 ID와 판정 연결을 검사한다. 실행 결과는 별도로 검증한다.

## 에이전트 하네스

- Codex와 Claude Code는 [공통 프로토콜](.agents/PROTOCOL.md)과 [런타임 대응](.agents/RUNTIME.md)을 따른다. 원본은 `.agents/skills/`와 `.agents/agents/`다. Claude 스킬은 심볼릭 링크로 연결하고 역할은 원본만 고친 뒤 `node .agents/scripts/sync-agents.mjs`로 생성한다.
- [코드 리뷰](.agents/skills/code-review/SKILL.md) · [회고](.agents/skills/harness-retro/SKILL.md) · [역할 작성](.agents/skills/agent-creator/SKILL.md)
- 인계 전 구현자는 군더더기를 걷어내고 리뷰어는 [냄새 목록](.agents/CODE_SMELLS.md)을 확인한다. 완료 전 `git diff --check HEAD`를 실행한다. [완료 훅](.agents/hooks/post-diff-check.mjs)은 공통 검사와 [변경 영역별 검사](README.md#작업-끝에-도는-검사)를 실행한다. 실패·미실행은 원인을 해결한 뒤 재검사한다. 훅은 비차단이며 CI가 병합을 제어한다.
