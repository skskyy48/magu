# Magu

AI 에이전트 여럿에게 역할을 나눠 맡겨 풀스택 웹 기능을 만드는 하네스입니다. Codex와 Claude Code에서 돌아갑니다. 요구사항을 정할 때부터 설계 승인, 목 우선 구현, 경계 검증, 코드 리뷰, 통합 테스트까지 단계마다 누가 맡았고 무엇을 보고 넘어갔는지 기록이 남습니다. 스택은 Next.js와 Spring Boot를 기준으로 잡았습니다.

> **English summary**
>
> Magu is a multi-agent harness for building full-stack web features with Codex and Claude Code. A feature starts with an interview that records unstated intent in `DESIGN.md`, then moves through requirements, API/UI/DB design approval, mock-first implementation, contract boundary checks, code review, and integration tests. Thirteen roles own the steps, and no role approves its own output. Requirements trace from a PRD acceptance criterion to a tagged test and a verdict, every test must fail before the code that passes it is written, and fixed defects are turned into checks or rules. Both runtimes are generated from the same sources in `.agents/`. Documentation is in Korean.

## 특징

- 작업을 Quick, Standard, Feature로 나눕니다. 문구 수정은 직접 확인하고, 일반 수정은 독립 검토를 거칩니다. 새 기능과 위험한 변경에는 전체 리뷰를 적용합니다.
- 새 기능은 인터뷰와 승인 절차를 거칩니다. 설계와 구현은 바뀌는 영역만 맡기고, API 연동은 구현자와 다른 역할이 검증합니다.
- 명세를 먼저 정하고(SDD), 테스트가 실패하는 걸 본 다음에 구현합니다(TDD). PRD 수용 기준에서 테스트, 판정까지 ID로 이어 두고 레드와 그린은 커밋을 따로 남깁니다.
- 글로 적은 규칙보다 검사를 더 믿습니다. 고친 결함은 검사나 규칙으로 남기고, 구조와 크기, 중복, 테스트 약화는 스크립트와 린트가 봅니다.
- 사람이 멈춰서 볼 지점과 반복 횟수 한도를 정해 뒀습니다. 한도에 닿으면 에이전트가 계속 붙들고 있지 않고 사람에게 넘깁니다.
- Codex와 Claude Code가 같은 원본을 씁니다. 역할 정의는 `.agents/`에 한 번만 쓰고, 두 런타임용 파일은 거기서 만들어 냅니다.

## 버전별 효과

하네스를 고칠 때마다 실제 프로젝트에 돌려서 재 봤습니다. 버전별로 자세한 내용은 [CHANGELOG](CHANGELOG.md)에 있습니다.

| 바꾼 것 | 결과 |
|---|---|
| 그린 뒤 점검, 코드 리뷰, 요구사항 근거 (v0.3) | 같은 요청의 변경 973줄 → 608줄, 36분 → 19분 |
| 수정 대상 표와 범위 검사 (v0.4) | 범위가 부풀기 쉬운 요청의 eval 통과 1/3 → 3/3 |
| 경계 검증 역할 eval (v0.5) | 실제 결함 3/3 검출, 머지 때 놓친 결함 2개 새로 발견 |
| 테스트 약화 검사 (v0.7) | 머지된 PR 8개에서 요구사항 테스트 삭제 2건 표시 |
| 교훈 절차 (v0.9) | fix 커밋 41개 중 반복된 결함 11개를 분류해 두 종류를 검사로 바꿈. 바꾸는 중 결함 2개가 더 드러남 |
| 안 쓰는 코드와 중복 검사 (v0.9.7) | 죽은 코드와 쓰지 않는 공개 export 27개 정리, 중복 0.95% |
| 테스트 컨테이너 한 번만 띄우기 (v0.9.10) | 백엔드 테스트 740개 4분 30초 → 1분 30초 |

기능 하나를 처음부터 끝까지 돌린 [예제](examples/)는 요구사항에서 통합 보고까지 28분 걸렸고, 경계 검증에서 실제 결함을 1건 잡았습니다.

## 빠른 시작

Codex 또는 Claude Code, Git, Node 22.13 이상이 필요합니다. 프런트엔드는 pnpm을, 백엔드 검사는 Java 21, Gradle Wrapper, Python 3.9 이상과 파일 잠금이 지원되는 환경을 사용합니다.

1. GitHub의 **Use this template**으로 저장소를 만듭니다. 기존 프로젝트에는 하네스 디렉터리와 `AGENTS.md`, [작업 기록 규칙](_workspace/AGENTS.md), 문서와 Git 제외 규칙을 기존 설정과 대조해서 반영하세요. 이미 쓰던 기능은 [이전 형식](#기능마다-남는-파일)을 확인하세요.
2. `docs/`의 문서 양식을 프로젝트에 맞게 채웁니다. PRD의 `### FR-001.`, `#### AC-001-01.` 같은 제목 형식은 그대로 둡니다.
3. Codex를 쓴다면 `~/.codex/config.toml`에 `features.multi_agent_v2 = true`와 `agents.max_concurrent_threads_per_session = 5`를 넣습니다. 여러 역할을 동시에 띄우려면 필요합니다. Claude Code는 따로 설정할 게 없습니다.
4. 기능 개발을 요청합니다. 예: "fullstack-feature로 게시글 상세 기능을 추가해줘 (PRD FR-002)"
5. 리더가 묻는 말에 답합니다. 추천 답이 맞으면 "응"이면 됩니다. 아래 [사람이 개입하는 때](#사람이-개입하는-때)에서 멈추면 확인해 주세요.
6. 작업이 끝나면 `git diff --check HEAD`를 돌려 검사 결과를 봅니다.

역할 원본을 고쳤으면 `node .agents/scripts/sync-agents.mjs`로 런타임별 파일을 다시 만들어 주세요.

## 작업 분류

[작업 분류표](.agents/CHANGE_CLASSIFICATION.md)에 따라 바꾸는 동작과 위험을 확인합니다. 구현 도중 범위가 커지면 다시 분류합니다.

| 모드 | 예 | 검토 |
|---|---|---|
| Quick | 동작과 접근성에 영향이 없는 오탈자 수정 | 작업자 자체 검토 |
| Standard | 기존 화면의 정렬 변경, 한 영역의 버그 수정 | `change-reviewer`의 독립 검토 |
| Feature | 새 화면, 새 엔드포인트, 실제 API 응답 변경, 여러 계층에 걸친 변경 | 아래 설계·승인 절차와 전체 리뷰 |

인증·권한, 개인정보, 저장·삭제 등 고위험 변경은 `Critical`로 표시하고 전체 리뷰를 진행합니다. 필수 검사 중 실행하지 못한 항목은 통과로 기록할 수 없습니다. [고위험 검사](.agents/skills/code-review/SKILL.md#정적-검사-준비)

## 요구사항에서 통합까지

```mermaid
flowchart LR
  A[0. 요구사항<br/>인터뷰 · DESIGN.md] --> B[1. 설계<br/>API · 화면 · DB]
  B --> C[2. 구현<br/>목 우선 · 레드→그린]
  C --> D[3. 경계 검증<br/>PASS · FIX · REDO]
  D -->|FIX| C
  D -->|REDO| B
  D --> E[4. 통합<br/>코드 리뷰 · 테스트]
  E -->|테스트 실패| C
```

| 단계 | 하는 일 | 맡는 역할 |
|---|---|---|
| 0. 요구사항 | 사용자를 인터뷰해 의도를 `DESIGN.md`에 남기고, 검증할 수 있는 항목으로 나눕니다 | 리더, `feature-pm` |
| 1. 설계 | 바뀌는 영역을 설계하고 PM 검토와 사용자 승인을 기록합니다 | 필요한 설계자와 PM |
| 2. 구현 | 테스트와 목을 먼저 만들고, 엔드포인트마다 경계를 확인합니다 | `backend-impl`, `frontend-impl`, `boundary-verifier` |
| 3. 경계 검증 | 전체 결과를 보고 통과, 수정, 재설계 중 하나로 판정합니다 | `boundary-verifier` |
| 4. 통합 | 코드 리뷰 뒤 테스트를 돌려 요구사항별로 판정하고, 고친 결함의 교훈을 남깁니다 | `code-review`, `test-suite`, `feature-pm` |

PM에게는 진행 상황과 막힌 일만 올라가고, 기술 얘기는 역할끼리 직접 주고받습니다. 판정 값과 메시지 형식, 반복 한도는 [공통 프로토콜](.agents/PROTOCOL.md)에 있습니다.

### 사람이 개입하는 때

| 언제 | 무엇을 |
|---|---|
| 요구사항을 쓰기 전 | 인터뷰에 답합니다. 3라운드, 질문 12개까지만 묻고, 못 물은 건 추천 답을 기본값으로 둡니다 |
| 요구사항을 정리했을 때 | 요구사항과 근거, 범위에서 뺀 후보를 확인합니다 |
| 화면을 설계하기 전 | 리더가 실제 서비스 화면을 3~5개 보여 주면 그중에서 방향을 고릅니다 |
| 근거가 부족한 큰 결정이 있을 때 | 그 결정만 답하면 됩니다. 나머지는 멈추지 않고 진행합니다 |
| 설계를 확정할 때 | 범위와 PRD 수용 기준, 변경할 계약을 확인합니다. 승인 근거와 승인 커밋을 남긴 뒤 구현합니다 |
| 반복 한도에 닿았을 때 | 설계 검토 3회, 같은 지적의 수정 2회, 재설계 2회, 같은 테스트 실패 2회를 넘으면 사람이 정합니다. 단계별로 어떻게 처리하는지는 [설계 노트](.agents/DESIGN.md#사람이-개입하는-때)에 있습니다 |

### 기능마다 남는 파일

기능마다 `_workspace/features/<slug>/`에 기록이 쌓입니다. 검사와 회고는 이 기록을 보고 돌아갑니다.

| 파일 | 단계 | 내용 |
|---|---|---|
| `requirements.json` | 0~4 | 요구사항, PRD 수용 기준, 위험과 역할, 검증 단계와 통과 여부 |
| `DESIGN.md` | 0~1 | 요청 원문과 문답, 설계, 수정 대상, 검증 책임과 승인 근거 |
| `INTEGRATION_REPORT.md` | 2~4 | TDD와 경계 검증, 필수 검사, 리뷰, 커버리지, 교훈과 최종 판정 |

API, UI, DB 명세는 바뀌는 부분에만 추가합니다. 기존 PRD의 수용 기준으로 충분하면 그 ID를 연결합니다. 새 동작이나 변경된 기준은 설계와 함께 승인받고 해당 PRD 절을 갱신합니다. [기능 기록과 단계별 명령](_workspace/AGENTS.md#기능-폴더)

[이전 형식의 예제](examples/game-detail/)는 그대로 보존합니다. 기존 프로젝트를 전환할 때만 전환 직전의 기능 slug를 [기존 기능 목록](.agents/scripts/legacy-features.json)에 등록하세요. 새 기능은 `record_version: 2`를 사용합니다.

## 스킬

| 스킬 | 언제 쓰나 |
|---|---|
| [`fullstack-feature`](.agents/skills/fullstack-feature/SKILL.md) | Feature의 요구사항부터 구현, 경계 검증과 통합까지 진행합니다 |
| [`single-layer-change`](.agents/skills/single-layer-change/SKILL.md) | Quick과 Standard의 의도 확인, 테스트, 구현, 검토를 진행합니다 |
| [`code-review`](.agents/skills/code-review/SKILL.md) | 구현·설계·보안·정적 분석 리뷰어 넷이 동시에 보고, 서로의 발견을 교차 확인합니다. 수정안은 요청할 때만 diff로 제안합니다 |
| [`harness-retro`](.agents/skills/harness-retro/SKILL.md) | 기능이 몇 개 쌓였을 때 기록에서 반복된 마찰을 찾고, 사용자와 함께 판단해 승인한 것만 검사나 규칙으로 바꿉니다 |
| [`agent-creator`](.agents/skills/agent-creator/SKILL.md) | 역할 원본을 만들거나 고칩니다 |

`fullstack-feature`는 무겁습니다. 로그인처럼 프런트엔드와 백엔드가 서로 다르게 가정하기 쉬운 기능에 쓰고, 작은 수정은 `single-layer-change`로 하는 게 낫습니다.

## 작업 끝에 도는 검사

`git diff --check HEAD`를 실행하면 완료 훅이 공통 검사에 변경한 영역의 검사를 더합니다. 하네스 변경은 스크립트 테스트, 앱 변경은 해당 앱 검사, 공유 입력과 미분류 변경은 구성된 전체 검사를 실행합니다. 앱을 만들기 전에는 하네스만 검사합니다. 실패와 미실행은 원인을 해결하고 다시 확인하세요. 훅은 결과를 알려 주며 병합 여부는 저장소 CI 설정에 따릅니다.

| 검사 | 확인하는 것 |
|---|---|
| 역할 동기화 | 생성된 역할 파일이 `.agents/agents/` 원본과 같은지 |
| 요구사항 추적 | 수용 기준 → 요구사항 → 테스트 태그 → 판정의 ID 연결이 끊기지 않았는지 |
| 기능 기록 | 요구사항의 근거, 승인 커밋, 레드·그린 기록, 필수 검사, 코드 리뷰와 최종 판정 |
| 문서 경로 | README, `AGENTS.md`, `docs/`, `.agents/`의 링크와 경로가 실제로 있는지 |
| 프런트엔드 린트 | FSD 의존 방향, 파일 300줄·함수 150줄·복잡도 20. 이미 넘던 파일은 [기준선](frontend/eslint-baseline.json)까지만 허용 |
| 안 쓰는 코드, 중복 | knip은 안 쓰는 파일과 export, 의존성을 찾고, jscpd는 중복이 1.5%를 넘으면 잡습니다 |

설계 승인과 통합 단계에서는 이것도 돌립니다.

- 수정 범위: 설계에 적은 수정 대상 표와 실제 diff를 맞춰 봅니다.
- 바뀐 줄 커버리지: PR이 건드린 실행 줄이 테스트로 얼마나 덮였는지 표로 보여 줍니다.
- 테스트 약화: 테스트를 지우거나 건너뛰거나, 단언을 줄이거나, 검사를 끄고 느슨하게 한 곳을 표시합니다. 그래도 되는지는 리뷰어가 판단합니다.

CI는 위 검사에 더해 프런트엔드를 빌드 한 번으로 묶고, 린트·단위 테스트 잡과 E2E 두 조각을 동시에 돌립니다. 빌드, ESLint, Playwright 브라우저는 캐시합니다. `frontend/package.json`이 생기기 전에는 하네스 검사만 돕니다.

백엔드 테스트는 PostgreSQL 컨테이너를 한 번만 띄우고 클래스마다 템플릿에서 복사한 새 데이터베이스를 씁니다. 방법은 [백엔드 규칙](backend/AGENTS.md#테스트-작성과-실행)에 있습니다.

같은 후보에서 전체 검사를 직접 실행하려면 아래 명령을 사용하세요. Feature의 통합 단계에는 [별도 필수 검사](_workspace/AGENTS.md#통합-보고서)가 있습니다.

```sh
git diff --check HEAD
printf '%s\n' '{"tool_input":{"command":"git diff --check HEAD"}}' | node .agents/hooks/post-diff-check.mjs --full
```

## 토큰 사용량 확인

Codex와 Claude Code에서 프로젝트 훅을 허용하면 메인 에이전트와 하위 에이전트가 응답을 마칠 때마다 사용량을 기록합니다. Codex에서는 `/hooks`로 `Stop`과 `SubagentStop`의 명령을 검토하고 승인한 뒤 새 세션을 시작하세요. 연결된 Git 워크트리에서는 기본 체크아웃의 `.codex/hooks.json`을 확인하세요.

저장소 루트에서 아래 명령을 실행하면 현재 워크트리의 합계와 세션별 내역을 볼 수 있습니다. 별도 모델 호출은 없습니다.

```sh
node .agents/scripts/local-usage.mjs --report
```

- `total`의 `fresh`는 신규 입력, `cached`는 캐시에서 읽은 입력, `output`은 출력 토큰입니다. Claude Code의 캐시 생성은 신규 입력으로 셉니다.
- `sessions`는 메인 세션별로 하위 에이전트 사용량을 합칩니다. `agents`는 하위 세션 수입니다. 같은 세션을 다시 읽으면 이전 누적값을 교체합니다.
- `missing`이 0보다 크면 일부 기록을 읽지 못했거나 메인 세션이 빠진 상태입니다. 갱신에 실패한 세션은 직전 값이 있으면 유지합니다.

Codex는 조회할 때 로컬 색인(`$CODEX_HOME/state_5.sqlite`, 기본 경로는 `~/.codex`)을 읽기 전용으로 열고, 현재 폴더에서 시작한 세션의 누락분을 로그에서 복구합니다. 진행 중인 세션도 포함합니다. 색인이 없거나 형식이 달라졌거나 Node에서 `node:sqlite`를 지원하지 않으면 저장한 기록만 보여 줍니다. 훅과 색인 양쪽에서 빠진 세션이나 훅이 실행되지 않은 Claude Code 세션은 파악할 수 없습니다.

집계 결과는 Git에서 제외한 `.harness/usage/`에 저장합니다. 대화 내용, 명령, 원본 경로를 복사하지 않으며 세션 식별자는 해시로 바꿉니다.

## 구성

```text
.
├── AGENTS.md                 저장소 공통 규칙 (TDD, 요구사항 태그, 하네스 소개)
├── frontend/                 프런트엔드 규칙(AGENTS.md)과 린트·knip·jscpd 설정
├── backend/AGENTS.md         백엔드 규칙
├── docs/                     PRD, 아키텍처, 디자인 시스템, 제품 구조 양식과 테스트 기준
├── contracts/openapi.yaml    프런트엔드와 백엔드가 함께 보는 API 계약
├── _workspace/               기능별 기록과 회고 (작업하면서 생김)
├── .agents/                  하네스 원본
│   ├── PROTOCOL.md           역할들이 공통으로 따르는 약속
│   ├── LESSONS.md            고친 결함을 검사나 규칙으로 남기는 절차
│   ├── CODE_SMELLS.md        구현자의 군더더기 정리와 리뷰어의 냄새 목록
│   ├── DESIGN.md             하네스 설계 노트
│   ├── RUNTIME.md            Codex와 Claude Code의 도구 이름 대응
│   ├── agents/               역할 정의 14개
│   ├── skills/               스킬 5개
│   ├── scripts/              검사와 집계 스크립트
│   ├── evals/                하네스 변경 효과를 재는 eval
│   └── hooks/                작업을 마무리할 때 도는 검사
├── .codex/, .claude/         런타임별 역할 정의 (원본에서 생성)
├── .github/                  CI(빌드 한 번, 검사·E2E 동시 실행), 공통 준비 액션, PR 템플릿
└── examples/                 실제 진행 기록
```

## 자세한 문서

| 문서 | 내용 |
|---|---|
| [설계 노트](.agents/DESIGN.md) | 왜 이렇게 만들었나: 역할 나누기, SDD, TDD, 규칙 관리, 실행에서 배운 것 |
| [공통 프로토콜](.agents/PROTOCOL.md) | 역할 사이의 메시지, 판정, 반복 한도 |
| [교훈 남기기](.agents/LESSONS.md) | 고친 결함을 검사나 규칙으로 바꾸는 절차 |
| [테스트 기준](docs/TESTING.md) | 계층 선택, 레드와 그린 |
| [군더더기와 코드 냄새](.agents/CODE_SMELLS.md) | 구현자와 리뷰어의 품질 기준 |
| [예제](examples/) | 상세 조회 기능 하나를 진행한 기록 |
| [Eval](.agents/evals/README.md) | 하네스 변경 효과를 같은 과제로 다시 돌려 재는 방법 |
| [CHANGELOG](CHANGELOG.md) | 버전별 문제, 변경, 결과 |

최근 변경:

| 버전 | 바꾼 것 |
|---|---|
| v0.9.11 | 작은 코드 수정 요청에도 `single-layer-change`가 걸리도록 설명과 원칙 수정 |
| v0.9.10 | 백엔드 테스트 컨테이너를 한 번만 띄우고 클래스마다 새 데이터베이스 받기 |
| v0.9.9 | 프런트엔드 CI를 빌드 한 번과 검사·E2E 동시 실행으로 나눔 |

## 한계

- 훅은 결과를 알려 줄 뿐 막지 않습니다. 병합까지 막고 싶다면 프로젝트 CI에 검사를 넣고 필수 검사로 지정하세요. 색 대비 같은 화면 규칙은 아직 린트로 강제하지 못해서, 역할의 자체 점검과 리뷰에 맡기고 있습니다.
- 기능 eval은 설계 승인까지, 역할 eval은 경계 검증 역할 하나만 봅니다. 구현과 코드 리뷰 역할까지 넓히는 게 다음 일입니다.
- Claude Code에서 리더가 절차를 건너뛰는 건 문서 규칙과 사후 기록 검사로만 막습니다. 실행 도중에 강제할 방법은 아직 없습니다.
- `DESIGN.md`도 결국 에이전트가 씁니다. 사용자가 정말 그렇게 말했는지는 Phase 0에서 사용자가 확인하는 수밖에 없습니다.
- 교훈 검사는 반영했다고 적은 파일이 있는지만 봅니다. 그 파일이 정말 그 결함을 막는지는 코드 리뷰가 판단합니다.
- 테스트 약화 검사는 정규식으로 diff를 훑기 때문에 오탐이 있습니다. 그래서 막지 않고 표시만 합니다.
- 프런트엔드 CI 구조는 실제 프로젝트에서 조각별 실행이 통과하는 것까지만 확인했습니다. CI 전체 시간이 얼마나 줄었는지는 아직 재지 못했습니다.
- 백엔드 테스트를 바꾼 뒤 실제 프로젝트에서 전체 실행 17번 중 한 번, HTTP 연결이 응답 없이 끊긴 실패가 있었습니다. 다시 나지 않아 원인은 찾지 못했습니다.
- 토큰을 덜 쓰면서 결과 품질은 지키도록 더 다듬어야 합니다.

문제나 제안은 [이슈](https://github.com/skskyy48/magu/issues)로 남겨 주세요.

## 라이선스

[MIT](LICENSE)
