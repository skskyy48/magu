# 프로젝트 작업 규칙

> 이 저장소는 웹 서비스(Next.js + Spring Boot)를 에이전트 팀으로 개발하기 위한 하네스 템플릿이다. `<...>`로 표시한 부분을 프로젝트에 맞게 채운다.

## 프로젝트 개요

<서비스가 해결하는 문제, 핵심 사용자, 대표 사용 흐름을 3~4문장으로 적는다.>

## 프로젝트 문서

- [제품 구조](docs/PRODUCT_OVERVIEW.md) — 사용 경험과 화면별 구성, 화면의 구현 상태.
- [PRD](docs/PRD.md) — 기능 요구사항, 수용 기준, 출시 검증과 미결정 사항.
- [아키텍처](docs/ARCHITECTURE.md) — 시스템 경계, 기술 스택, 저장소 구조, 데이터 처리와 API 계약, 배포 기준.
- [디자인 시스템](docs/DESIGN_SYSTEM.md) — 디자인 토큰, 공용 컴포넌트, 재사용과 뷰의 책임, UI 테스트 기준.
- [테스트 기준](docs/TESTING.md) — 테스트 계층을 고르는 기준, 작성 규칙, 커버리지 사용법.

## 기술 스택

- **프런트엔드** — Next.js(App Router), TanStack Query, Jotai, <스타일링·디자인 시스템>
- **백엔드** — Java 21, Spring Boot, PostgreSQL(Flyway)
- **인프라 및 운영 도구** — <배포·관측 도구>

버전과 선택 이유는 [아키텍처의 기술 스택](docs/ARCHITECTURE.md#4-기술-스택)을 따른다.

## 프로젝트 구조

- `frontend/` — Next.js 웹 애플리케이션. 프런트엔드 작업 전 [프런트엔드 작업 규칙](frontend/AGENTS.md)을 읽는다.
- `backend/` — Spring Boot API 서버. 백엔드 작업 전 [백엔드 작업 규칙](backend/AGENTS.md)을 읽는다.
- `contracts/openapi.yaml` — 프런트엔드와 백엔드가 공유하는 API 계약
- `docs/` — 프로젝트 기획, 설계, 운영 문서
- `_workspace/features/<slug>/` — 기능별 요구사항(`requirements.json`), 설계 승인과 검증 기록
- `examples/` — 하네스로 실제 기능 하나를 끝까지 진행한 기록
- `.agents/` — 에이전트 하네스 원본. 아래 [에이전트 하네스](#에이전트-하네스) 참고

전체 배치는 [아키텍처의 저장소 구조](docs/ARCHITECTURE.md#6-저장소-구조)를 따른다.

## 테스트 권장 구성

- **웹 E2E · Playwright** — API는 MSW 목으로 대체해 화면 흐름을 검증한다. 모바일과 데스크톱 브라우저에서 대표 사용자 흐름과 실패·복구 흐름을 확인한다.
- **백엔드 · JUnit Jupiter, Spring Boot Test** — 도메인 규칙을 단위 테스트하고 주요 API의 입력 처리와 응답을 검증한다.
- **DB 통합 · Testcontainers** — 테스트용 PostgreSQL에서 마이그레이션과 기능 데이터의 저장·조회를 검증한다.
- **프런트엔드 단위 · Vitest** — 브라우저와 독립적인 프런트엔드 로직을 검증한다.

브라우저 자동화로 확인할 수 없는 동작(실기기 권한, 센서 등)은 실기기로 확인하고 자동 검증 결과와 구분해 기록한다. 계층을 고르는 기준과 작성 규칙은 [테스트 기준](docs/TESTING.md)을 따른다.

## 작업 원칙

- **스킬 고르기** — `frontend/`, `backend/`의 코드를 고치는 요청은 작아도 고치기 전에 [`single-layer-change`](.agents/skills/single-layer-change/SKILL.md)와 [`fullstack-feature`](.agents/skills/fullstack-feature/SKILL.md) 중 하나로 시작하고, 고른 스킬과 이유를 한 줄로 알린다. 원인 조사만 하는 요청은 고치기로 넘어갈 때 고른다.
- **착수 전** — 전제와 완료 기준을 공유한다. 결과를 크게 바꾸는 모호한 요구사항은 구현 전에 확인한다.
- **변경 범위** — 요청을 충족하는 가장 단순한 변경을 선택한다. 요청과 직접 관련된 부분만 수정하고 기존 코드와 문서의 스타일을 따른다.
- **완료 검증** — 변경한 동작을 관련 테스트와 실제 사용 흐름에서 확인한다.
- **머지 뒤 수정** — 이미 머지된 기능의 결함을 고치는 커밋은 `fix(<기능 slug>): ...`처럼 scope에 `_workspace/features/`의 기능 slug를 쓴다. 기능별로 머지 뒤 수정이 몇 번 있었는지 커밋 기록만으로 셀 수 있다. 고친 뒤에는 [교훈 남기기](.agents/LESSONS.md)로 같은 실수가 다시 생길지 판단하고, 생긴다면 검사나 모듈 `AGENTS.md`의 규칙으로 남긴다.

### TDD

기능 추가와 버그 수정은 검증할 수 있는 작은 동작 단위로 나누고, 레드 → 그린 → 리팩터링 순서로 진행한다.

1. **레드** — 기능은 PRD의 수용 기준, 공용 UI는 디자인 시스템의 동작 기준을 검증하는 테스트를 먼저 작성한다. 구현을 변경하기 전에 기대한 동작이 없어서 테스트가 실패하는지 확인한다. 레드로 인정하는 실패와 건너뛰고 싶을 때의 판단은 [테스트 기준의 레드와 그린](docs/TESTING.md#8-레드와-그린)을 따른다.
2. **그린** — 테스트를 통과시키는 최소한의 코드를 작성하고, 같은 테스트를 다시 실행해 통과를 확인한다.
3. **리팩터링** — 필요하면 동작을 유지하면서 코드를 정리한다. 변경과 관련된 테스트를 다시 실행해 통과를 확인한다.

요구사항을 검증하는 테스트는 이름에 `[<요구사항 ID>]` 태그를 붙인다(예: `[post-list-002]`, Java는 `@DisplayName`). 요구사항은 `_workspace/features/<slug>/requirements.json`의 `ac_ids`로 PRD의 수용 기준과 연결한다. `node .agents/scripts/check-traceability.mjs`가 요구사항 → AC → 테스트 → 통합 판정의 ID 연결을 검사하며 CI에서도 실행한다. 테스트의 통과 여부는 이 검사가 아니라 테스트 실행 결과로 확인한다.

## 에이전트 하네스

Codex와 Claude Code는 같은 원본을 사용한다. 원본은 `.agents/`에 두고, 역할이 함께 쓰는 입력·메시지·판정·반복 한도는 [공통 프로토콜](.agents/PROTOCOL.md), 런타임별 도구 이름은 [런타임 도구 대응](.agents/RUNTIME.md)을 따른다.

| 스킬 | 용도 | 런타임 |
|---|---|---|
| [`fullstack-feature`](.agents/skills/fullstack-feature/SKILL.md) | 기능 요구사항 분석, API·UI·DB 설계 승인, 목 우선 구현, 경계 검증, 코드 리뷰와 E2E 통합 보고 | Codex, Claude Code |
| [`single-layer-change`](.agents/skills/single-layer-change/SKILL.md) | 백엔드·프런트엔드·스타일·DB 중 한 영역만 바꾸는 수정과 버그 수정의 의도 확인, TDD와 코드 리뷰 | Codex, Claude Code |
| [`code-review`](.agents/skills/code-review/SKILL.md) | Git 변경 검토, 발견 교차 검증, 수정안 제안과 재검토 | Codex, Claude Code(원본 파일로 실행) |
| [`harness-retro`](.agents/skills/harness-retro/SKILL.md) | 여러 기능에 걸친 하네스 마찰을 기능 기록과 사용자 문답으로 찾아 승인받은 것만 검사·규칙으로 반영 | Codex, Claude Code |
| [`agent-creator`](.agents/skills/agent-creator/SKILL.md) | 에이전트 원본의 작성과 수정 | Codex |

- **스킬** — `.agents/skills/`가 원본이다. `.claude/skills/`는 Claude Code에서 쓰는 스킬만 원본에 심볼릭 링크로 연결한다.
- **에이전트** — `.agents/agents/<name>.md`만 고친다. `node .agents/scripts/sync-agents.mjs`로 `.codex/agents/`와 `.claude/agents/`를 생성한다. 원본의 `runtimes`로 생성할 런타임을 정한다.
- **교훈** — 고친 결함이 다시 생기지 않게 검사나 규칙으로 남기는 절차는 [교훈 남기기](.agents/LESSONS.md)를 따른다.
- **군더더기와 냄새** — 구현자는 인계 전에 diff의 군더더기를 걷어내고, 리뷰어는 같은 문서의 냄새 목록으로 본다. [군더더기와 코드 냄새](.agents/CODE_SMELLS.md)
- **완료 점검** — 작업을 마치기 전에 `git diff --check HEAD`를 실행한다. 훅이 프런트엔드 `tsc`·ESLint·안 쓰는 코드(knip)·중복 코드(jscpd), 에이전트 동기화, 요구사항 추적, 기능 기록(`node .agents/scripts/check-records.mjs`)과 문서 경로(`node .agents/scripts/check-doc-paths.mjs`) 결과를 함께 보고한다. 훅은 실행을 막지 않으므로 실패가 보고되면 고친 뒤 다시 실행한다. 병합을 막는 관문은 CI다.
