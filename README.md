# Magu

Codex와 Claude Code에서 여러 AI 에이전트가 역할을 나눠 풀스택 웹 기능을 개발하는 하네스입니다. 요구사항부터 설계 승인, 목 우선 구현, 경계 검증, 코드 리뷰, 통합 테스트까지 단계마다 담당 역할과 확인 근거를 남깁니다. Next.js와 Spring Boot 스택을 기준으로 합니다.

> **English summary**
>
> Magu is a multi-agent harness for building full-stack web features with Codex and Claude Code. A feature starts with an interview that records unstated intent in `BRIEF.md`, then moves through requirements, API/UI/DB design approval, mock-first implementation, contract boundary checks, code review, and integration tests. Thirteen roles own the steps, and no role approves its own output. Requirements trace from a PRD acceptance criterion to a tagged test and a verdict, every test must fail before the code that passes it is written, and fixed defects are turned into checks or rules. Both runtimes are generated from the same sources in `.agents/`. Documentation is in Korean.

## 특징

- **요청에 쓰지 않은 의도를 먼저 묻습니다.** 리더가 추천 답을 붙인 질문으로 사용자를 인터뷰하고, 요구사항의 근거는 그 기록에서만 가져옵니다.
- **만드는 역할과 확인하는 역할을 나눕니다.** 설계는 PM이 승인하고, 구현은 경계 검증 역할과 리뷰어 넷이 확인합니다. 자기가 만든 결과를 자기가 승인하지 않습니다.
- **명세부터 정하고(SDD), 테스트가 먼저 실패해야 구현합니다(TDD).** PRD 수용 기준부터 테스트와 판정까지 ID로 잇고, 레드와 그린을 각각 커밋으로 남깁니다.
- **글로 쓴 규칙보다 검사를 믿습니다.** 고친 결함은 검사나 규칙으로 남기고, 구조·크기·중복·테스트 약화는 스크립트와 린트가 확인합니다.
- **사람이 멈춰서 볼 지점과 반복 한도가 정해져 있습니다.** 한도에 닿으면 에이전트가 붙잡고 있지 않고 사람에게 넘깁니다.
- **Codex와 Claude Code가 같은 원본을 씁니다.** `.agents/`의 원본에서 두 런타임의 역할 정의를 생성합니다.

## 측정한 결과

하네스를 고칠 때마다 실제 프로젝트에서 재 본 값입니다. 버전별 자세한 내용은 [CHANGELOG](CHANGELOG.md)에 있습니다.

| 바꾼 것 | 결과 |
|---|---|
| 그린 뒤 점검, 코드 리뷰, 요구사항 근거 (v0.3) | 같은 요청의 변경 973줄 → 608줄, 36분 → 19분 |
| 수정 대상 표와 범위 검사 (v0.4) | 범위가 부풀기 쉬운 요청의 eval 통과 1/3 → 3/3 |
| 경계 검증 역할 eval (v0.5) | 실제 결함 3/3 검출, 머지 때 놓친 결함 2개 새로 발견 |
| 테스트 약화 검사 (v0.7) | 머지된 PR 8개에서 요구사항 테스트 삭제 2건 표시 |
| 교훈 절차 (v0.9) | fix 커밋 41개 중 반복된 결함 11개를 분류해 두 종류를 검사로 바꿈. 바꾸는 중 결함 2개가 더 드러남 |
| 안 쓰는 코드와 중복 검사 (v0.9.7) | 죽은 코드와 쓰지 않는 공개 export 27개 정리, 중복 0.95% |

기능 하나를 끝까지 진행한 [예제](examples/)는 요구사항부터 통합 보고까지 28분이 걸렸고, 경계 검증에서 실제 결함 1건을 잡았습니다.

## 빠른 시작

**필요한 것**: Codex 또는 Claude Code, Git, Node 22와 pnpm, Java 21(백엔드)

1. GitHub의 **Use this template**으로 새 저장소를 만듭니다. 기존 프로젝트에 넣으려면 `.agents/`, `.codex/`, `.claude/`, `AGENTS.md`, `frontend/AGENTS.md`, `backend/AGENTS.md`, `docs/TESTING.md`를 복사하고 `AGENTS.md`의 프로젝트 설명을 고칩니다.
2. `docs/`의 문서 양식을 프로젝트에 맞게 채웁니다. PRD의 `### FR-001.`, `#### AC-001-01.` 같은 제목 형식은 그대로 둡니다.
3. Codex를 쓴다면 `~/.codex/config.toml`에 `features.multi_agent_v2 = true`와 `agents.max_concurrent_threads_per_session = 5`를 넣습니다. 여러 역할을 동시에 띄우는 데 필요합니다. Claude Code는 따로 설정할 것이 없습니다.
4. 기능 개발을 요청합니다. 예: "fullstack-feature로 게시글 상세 기능을 추가해줘 (PRD FR-002)"
5. 리더의 질문에 답합니다. 추천 답이 맞으면 "응"으로 충분합니다. 아래 [사람이 확인하는 지점](#사람이-확인하는-지점)에서 멈추면 확인해 줍니다.
6. 작업이 끝나면 `git diff --check HEAD`로 검사 결과를 확인합니다.

역할 원본을 고쳤다면 `node .agents/scripts/sync-agents.mjs`로 런타임별 파일을 다시 만듭니다.

## 기능 하나가 지나가는 길

```mermaid
flowchart LR
  A[0. 요구사항<br/>인터뷰 · BRIEF.md] --> B[1. 설계<br/>API · 화면 · DB]
  B --> C[2. 구현<br/>목 우선 · 레드→그린]
  C --> D[3. 경계 검증<br/>PASS · FIX · REDO]
  D -->|FIX| C
  D -->|REDO| B
  D --> E[4. 통합<br/>코드 리뷰 · 테스트]
  E -->|테스트 실패| C
```

| 단계 | 하는 일 | 맡는 역할 |
|---|---|---|
| 0. 요구사항 | 사용자를 인터뷰해 의도를 `BRIEF.md`에 남기고, 검증할 수 있는 항목으로 나눕니다 | 리더, `feature-pm` |
| 1. 설계 | API, 화면, DB를 설계하고 서로 맞춘 뒤 PM이 승인합니다 | `api-designer`, `ui-designer`, `db-migrator` |
| 2. 구현 | 테스트와 목을 먼저 만들고, 엔드포인트마다 경계를 확인합니다 | `backend-impl`, `frontend-impl`, `boundary-verifier` |
| 3. 경계 검증 | 전체 결과를 보고 통과, 수정, 재설계 중 하나로 판정합니다 | `boundary-verifier` |
| 4. 통합 | 코드 리뷰 뒤 테스트를 돌려 요구사항별로 판정하고, 고친 결함의 교훈을 남깁니다 | `code-review`, `test-suite`, `feature-pm` |

PM은 진행 상태와 막힌 일만 받고, 기술적인 이야기는 역할끼리 직접 나눕니다. 판정 값, 메시지 형식, 반복 한도는 [공통 프로토콜](.agents/PROTOCOL.md)에 있습니다.

### 사람이 확인하는 지점

| 언제 | 무엇을 |
|---|---|
| 요구사항을 쓰기 전 | 인터뷰에 답합니다. 라운드 3회, 질문 12개까지이고 묻지 못한 것은 추천 답을 기본값으로 남깁니다 |
| 요구사항을 정리했을 때 | 요구사항과 근거, 범위에서 뺀 후보를 확인합니다 |
| 화면을 설계하기 전 | 리더가 보여 주는 실제 서비스 화면 3~5개 중에서 방향을 고릅니다 |
| 근거가 부족한 큰 결정이 있을 때 | 그 결정만 답합니다. 나머지 범위는 계속 진행합니다 |
| 설계가 승인됐을 때 | 구현 전에 직접 확인하는 것을 권합니다 |
| 반복 한도에 닿았을 때 | 설계 검토 3회, 같은 지적의 수정 2회, 재설계 2회, 같은 테스트 실패 2회를 넘으면 사람이 정합니다. 단계별 처리는 [설계 노트](.agents/DESIGN.md#사람에게-확인받는-지점)에 있습니다 |

### 남는 기록

기능마다 `_workspace/features/<slug>/`에 기록이 남고, 검사와 회고가 이 기록을 읽습니다.

| 파일 | 단계 | 내용 |
|---|---|---|
| `BRIEF.md` | 0 | 요청 원문, 인터뷰 문답, 참고 화면 |
| `requirements.json` | 0 | 요구사항, 근거, PRD 수용 기준, `test_steps`, 통과 여부 |
| `API.openapi.yaml`, `UI.md`, `DB.md` | 1 | 설계 |
| `DESIGN_REVIEW.md` | 1 | 설계 검토, 수정 대상 표, 승인 파일의 해시 |
| `BOUNDARY_REVIEW.md` | 2~3 | 경계 검증 판정, 레드·그린 커밋, 범위 밖 변경 |
| `INTEGRATION_REPORT.md` | 4 | 코드 리뷰 결과, 요구사항별 판정, 커버리지, 교훈 |

실제 기록은 [예제](examples/game-detail/)에서 볼 수 있습니다.

## 스킬

| 스킬 | 언제 쓰나 |
|---|---|
| [`fullstack-feature`](.agents/skills/fullstack-feature/SKILL.md) | API 계약, 화면, DB 중 둘 이상을 함께 바꾸는 기능. 위 다섯 단계를 거칩니다 |
| [`single-layer-change`](.agents/skills/single-layer-change/SKILL.md) | 한 영역만 바꾸는 수정과 버그 수정. 한 에이전트가 의도 확인, TDD, 군더더기 정리, 코드 리뷰를 거칩니다 |
| [`code-review`](.agents/skills/code-review/SKILL.md) | 구현·설계·보안·정적 분석 리뷰어 넷이 동시에 보고, 서로의 발견을 교차 확인합니다. 수정안은 요청할 때만 diff로 제안합니다 |
| [`harness-retro`](.agents/skills/harness-retro/SKILL.md) | 기능이 몇 개 쌓였을 때 기록에서 반복된 마찰을 찾고, 사용자와 함께 판단해 승인한 것만 검사나 규칙으로 바꿉니다 |
| [`agent-creator`](.agents/skills/agent-creator/SKILL.md) | 역할 원본을 만들거나 고칩니다 |

`fullstack-feature`는 무겁습니다. 로그인처럼 프런트엔드와 백엔드가 서로 다른 가정을 하기 쉬운 기능에 쓰고, 작은 수정은 `single-layer-change`로 합니다.

## 자동으로 확인하는 것

에이전트가 `git diff --check`로 작업을 마무리하면 훅이 아래 검사를 돌려 결과를 바로 보여 줍니다. 훅은 알려 주기만 하고, 병합을 막는 관문은 CI입니다. 검사마다 왜 넣었는지는 [설계 노트](.agents/DESIGN.md#자동으로-확인하는-것)에 있습니다.

| 검사 | 확인하는 것 |
|---|---|
| 역할 동기화 | 생성된 역할 파일이 `.agents/agents/` 원본과 같은지 |
| 요구사항 추적 | 수용 기준 → 요구사항 → 테스트 태그 → 판정의 ID 연결이 끊기지 않았는지 |
| 기능 기록 | 코드 리뷰, 커버리지, 교훈 절이 있는지, 레드·그린 커밋이 main 기록에 있는지, 요구사항 근거가 `BRIEF.md`에 그대로 있는지 |
| 문서 경로 | README, `AGENTS.md`, `docs/`, `.agents/`의 링크와 경로가 실제로 있는지 |
| 프런트엔드 린트 | FSD 의존 방향, 파일 300줄·함수 150줄·복잡도 20. 이미 넘던 파일은 [기준선](frontend/eslint-baseline.json)까지만 허용 |
| 안 쓰는 코드, 중복 | knip이 쓰지 않는 파일·export·의존성을, jscpd가 중복 비율 1.5% 초과를 잡습니다 |

설계 승인과 통합 단계에서는 다음도 돌립니다.

- **수정 범위**: 설계의 수정 대상 표와 실제 diff를 대조합니다.
- **바뀐 줄 커버리지**: PR이 바꾼 실행 줄의 커버리지를 표로 보여 줍니다.
- **테스트 약화**: 테스트 삭제, 건너뛰기, 단언 감소, 검사 억제·완화를 표시하고 리뷰어가 정당한지 판단합니다.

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
│   ├── agents/               역할 정의 13개
│   ├── skills/               스킬 5개
│   ├── scripts/              검사와 집계 스크립트
│   ├── evals/                하네스 변경 효과를 재는 eval
│   └── hooks/                작업을 마무리할 때 도는 검사
├── .codex/, .claude/         런타임별 역할 정의 (원본에서 생성)
├── .github/                  CI, PR 템플릿
└── examples/                 실제 진행 기록
```

## 더 읽기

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
| v0.9.8 | README 재구성, 설계 노트(`.agents/DESIGN.md`) 분리 |
| v0.9.7 | 안 쓰는 코드(knip)와 중복 코드(jscpd) 검사 |
| v0.9.6 | FSD 경계와 크기·복잡도 린트, 기존 파일 기준선 |

## 한계

- 훅은 결과를 알려 줄 뿐 막지 않습니다. 병합을 막으려면 프로젝트 CI에 검사를 더하고 필수 검사로 지정해야 합니다. 색 대비 같은 화면 규칙은 아직 린트로 강제하지 않고 역할의 자체 점검과 리뷰에 맡깁니다.
- 기능 eval은 설계 승인까지, 역할 eval은 경계 검증 역할 하나만 봅니다. 구현과 코드 리뷰 역할로 넓히는 것이 다음 과제입니다.
- Claude Code에서 리더가 절차를 줄이는 일은 문서 규칙과 사후 기록 검사로만 막습니다. 실행 중에 강제하지는 못합니다.
- `BRIEF.md`도 에이전트가 씁니다. 사용자가 정말 그렇게 말했는지는 Phase 0의 사용자 확인에 맡깁니다.
- 교훈 검사는 반영 위치의 파일이 있는지만 봅니다. 그 파일이 정말 그 결함을 막는지는 코드 리뷰가 판단합니다.
- 테스트 약화 검사는 정규식으로 diff를 봐서 오탐이 있습니다. 그래서 막지 않고 표시만 합니다.
- 토큰 사용량을 줄이면서 결과 품질을 유지하는 방향으로 다듬어야 합니다.

문제나 제안은 [이슈](https://github.com/skskyy48/magu/issues)로 남겨 주세요.

## 라이선스

[MIT](LICENSE)
