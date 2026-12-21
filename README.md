# Magu

**Magu는 Codex와 Claude Code에서 작업 범위와 위험에 따라 개발 절차를 고르는 하네스입니다.** Next.js와 Spring Boot 프로젝트를 기준으로 만들었습니다.

작은 수정은 작업자가 직접 확인하고, 동작이 바뀌면 독립 검토를 거칩니다. 새 기능은 요구사항과 설계를 승인받은 뒤 구현하고 테스트 결과까지 기록합니다.

[빠른 시작](#빠른-시작) · [작업 분류](#작업-분류) · [기능 기록](#기능마다-남는-파일) · [완료 검사](#작업-끝에-도는-검사) · [토큰 사용량](#토큰-사용량-확인)

> **English summary**
>
> Magu is a development harness for Codex and Claude Code. It selects a workflow based on scope and risk, from self-reviewed copy edits to full-stack features with design approval and integration tests. Both runtimes share 14 role definitions. Token usage is tracked locally.

## 경량화로 달라진 점

| 항목 | 현재 방식 |
|---|---|
| 지침 | 작업자와 검토자가 각자 필요한 절부터 읽습니다. 변경한 코드와 호출자, 테스트 근거는 직접 확인합니다. |
| 역할 | 작은 변경은 한 명이 처리합니다. 새 기능은 변경이 필요한 영역에만 설계자와 구현자를 배정합니다. |
| 기록 | 새 기능의 기본 기록은 세 파일입니다. API·화면·DB 상세 명세는 필요한 경우에만 추가합니다. |
| 검사 | 로컬에서는 변경한 영역을 중심으로 검사합니다. 새 기능을 통합할 때는 프런트엔드와 백엔드 전체 검사 결과가 모두 필요합니다. |

[v0.9.11](https://github.com/skskyy48/magu/tree/v0.9.11)에서 [경량화 적용 시점](https://github.com/skskyy48/magu/pull/1)까지 루트 `AGENTS.md`의 크기는 8,329바이트에서 3,652바이트로 약 56% 줄었습니다. 실제 토큰 사용량은 작업에 따라 달라집니다. 절감 효과를 확인하려면 [같은 과제로 전후를 비교하세요](.agents/evals/README.md#실제-작업-비교).

## 빠른 시작

1. GitHub에서 **Use this template**을 선택해 저장소를 만듭니다. 이 템플릿에는 하네스와 문서 양식, 검사 설정이 들어 있습니다. 웹 앱과 API 서버 코드는 프로젝트에서 준비합니다.
2. [AGENTS.md](AGENTS.md)에 서비스와 기술 스택을 적고 [PRD](docs/PRD.md)의 수용 기준을 채웁니다. 추적 검사가 읽는 `### FR-001.`, `#### AC-001-01.` 제목 형식은 유지합니다.
3. Git과 Node.js 22.13 이상을 준비하고 Codex 또는 Claude Code에서 저장소를 엽니다. [런타임별 설정](.agents/RUNTIME.md)을 확인한 뒤 사용할 [완료 검사 훅](#작업-끝에-도는-검사)과 [토큰 집계 훅](#토큰-사용량-확인)을 검토해 허용합니다.
4. 원하는 동작을 평소처럼 요청합니다. 에이전트가 작업 모드와 검토 방식, 완료 기준을 먼저 설명합니다.

> **예시 요청**
>
> “게시글 목록에서 제목을 누르면 상세 화면을 열어 줘. 기존 조회 API를 쓰고, 삭제된 글은 목록으로 돌아갈 수 있게 해 줘.”

기존 프로젝트에 적용한다면 `.agents/`, `.codex/`, `.claude/`와 영역별 `AGENTS.md`, [기록 규칙](_workspace/AGENTS.md), [Git 제외 규칙](.gitignore), [CI 설정](.github/workflows/ci.yml)을 기존 설정과 대조해 병합하세요. 특히 사용 중인 훅과 이전 기능 기록을 보존하세요.

## 작업 분류

| 요청 예시 | 모드 | 검토 방식 |
|---|---|---|
| “로그인 안내 문구의 오타만 고쳐 줘.” | Quick | 동작과 접근성에 영향이 없으면 작업자가 직접 확인 |
| “비밀번호를 표시할 때 입력창의 포커스를 유지해 줘.” | Standard | 한 영역에서 구현하고 `change-reviewer`가 독립 검토 |
| “기존 API로 로그인 이력 화면을 추가해 줘.” | Feature | 요구사항과 설계 승인, 구현, 경계 검증, 전체 리뷰와 통합 검사 |

**`Critical`은 위험을 표시하는 태그입니다.** 예를 들어 서버에서 세션 만료 조건만 바꾸는 작업은 `Standard + Critical`입니다. 인증·권한, 개인정보, 저장·삭제 등 고위험 동작이 바뀌면 전체 리뷰를 거칩니다. [필수 검사](.agents/skills/code-review/SKILL.md#정적-검사-준비)가 빠지면 통과로 처리할 수 없습니다.

Quick과 Standard는 [단일 영역 변경](.agents/skills/single-layer-change/SKILL.md), Feature는 [풀스택 기능](.agents/skills/fullstack-feature/SKILL.md) 절차를 따릅니다. 구현 중 API 응답이나 다른 계층까지 바뀌면 [공통 분류표](.agents/CHANGE_CLASSIFICATION.md)로 다시 판단합니다.

## 요구사항에서 통합까지

Feature를 진행할 때는 다음 다섯 단계를 거칩니다.

| 단계 | 진행 방식 |
|---|---|
| 0. 요구사항 | 리더가 코드와 문서로 확인할 수 없는 결정을 묻습니다. 사용자가 요구사항과 이번 범위에서 뺄 항목을 확인합니다. |
| 1. 설계 | 필요한 역할이 API·화면·DB를 설계합니다. PM이 검토하고 사용자가 승인한 뒤, 승인한 파일과 기준 커밋을 기록합니다. |
| 2. 구현 | 동작별로 실패하는 테스트를 먼저 확인합니다. 프런트엔드는 모의 API로 시작해 실제 서버와 연결합니다. |
| 3. 경계 검증 | 구현자와 다른 역할이 계약, 실제 응답, 화면 상태를 대조합니다. 구현 오류는 2단계로, 설계 문제는 1단계로 돌려보냅니다. 판단이 어려우면 미해결로 남깁니다. |
| 4. 통합 | 구현·설계·보안·정적 분석 리뷰와 테스트 결과를 확인하고 요구사항별 판정과 근거를 기록합니다. |

### 기능마다 남는 파일

새 기능은 `_workspace/features/<slug>/`에 `record_version: 2` 형식으로 기록합니다.

| 파일 | 내용 |
|---|---|
| `requirements.json` | 요구사항 ID, PRD 수용 기준, 위험, 담당 역할, 검증 단계와 통과 여부 |
| `DESIGN.md` | 요청 원문, 문답, 설계 결정, 수정 범위, 검증 책임과 승인 근거 |
| `INTEGRATION_REPORT.md` | 테스트의 실패·통과 기록, 경계 검증, 리뷰, 필수 검사, 최종 판정과 교훈 |

**PRD는 계속 사용합니다.** 기존 수용 기준으로 충분하면 `ac_ids`에 해당 ID를 연결합니다. 새 동작이 필요하거나 기준이 달라지면 설계와 함께 승인받고 해당 절만 갱신합니다. 테스트 제목에 요구사항 ID를 넣어 수용 기준부터 통합 판정까지 추적합니다.

[이전 형식](examples/game-detail/)에서 전환할 때는 기존 기능의 식별자만 [목록](.agents/scripts/legacy-features.json)에 등록합니다. 자세한 형식과 단계별 검사 명령은 [기능 기록 규칙](_workspace/AGENTS.md#기능-폴더)에 있습니다.

## 작업 끝에 도는 검사

에이전트가 `git diff --check HEAD`를 실행하면 활성화된 `PostToolUse` 훅이 [완료 검사](.agents/hooks/post-diff-check.mjs)를 호출합니다. 일반 터미널에서 이 Git 명령만 실행하면 Git의 공백 오류 검사만 수행합니다.

- **공통** — 역할 정의 동기화, 요구사항 추적, 기능 기록, 문서 경로를 확인합니다.
- **하네스 변경** — 스크립트 테스트를 추가합니다.
- **앱 변경** — 해당 앱의 타입 검사, 린트, 단위 테스트 등 설정된 검사를 실행합니다. 백엔드는 같은 작업 트리에서 동시에 요청된 동일한 전체 Gradle 테스트를 한 번만 실행합니다.
- **공유 입력이나 분류하기 어려운 변경** — 구성된 모든 영역을 검사합니다. 앱을 만들기 전에는 공통 검사와 하네스 테스트만 실행합니다.

훅을 사용하지 않거나 전체 검사를 직접 실행하려면 저장소 루트에서 다음 명령을 실행하세요.

```sh
git diff --check HEAD
printf '%s\n' '{"tool_input":{"command":"git diff --check HEAD"}}' | node .agents/hooks/post-diff-check.mjs --full
```

완료 훅은 결과를 보고합니다. 실패와 미실행 항목은 원인을 확인하고 다시 검사하세요. **Feature 통합 시** [필수 검사 실행기](_workspace/AGENTS.md#통합-보고서)로 같은 구현 커밋에서 `pnpm test:coverage`와 `./gradlew test --rerun --no-build-cache`의 근거를 모두 남깁니다. 프런트엔드에는 pnpm, 백엔드에는 Java 21, Gradle Wrapper, Python 3.9 이상과 파일 잠금 지원이 필요합니다.

## 토큰 사용량 확인

`Stop`과 `SubagentStop` 훅은 메인 에이전트와 하위 에이전트가 응답을 마칠 때 사용량을 기록합니다. Codex에서는 `/hooks`에서 두 명령을 검토해 승인한 뒤 새 세션을 시작하세요. 연결된 Git 워크트리에서는 기본 체크아웃의 [.codex/hooks.json](.codex/hooks.json)을 확인하세요. Claude Code 설정은 [.claude/settings.json](.claude/settings.json)에 있습니다.

저장소 루트에서 실행하면 추가 모델 호출 없이 현재 워크트리의 사용량을 확인할 수 있습니다.

```sh
node .agents/scripts/local-usage.mjs --report
```

| 출력 | 읽는 법 |
|---|---|
| `total.fresh` | 신규 입력 토큰. Claude Code의 캐시 생성분도 포함합니다. |
| `total.cached` | 캐시에서 읽은 입력 토큰 |
| `total.output` | 출력 토큰 |
| `sessions` | 메인 세션별로 하위 에이전트 사용량을 합친 내역. 같은 세션은 마지막 누적값만 반영합니다. |
| `missing` | 읽을 수 없는 기록과 메인 세션이 빠진 그룹 수. 갱신에 실패하면 직전 값을 유지합니다. |

집계 결과는 Git에서 제외한 `.harness/usage/`에 저장합니다. 세션 ID는 해시로 바꾸고 대화 내용, 명령, 원본 경로는 복사하지 않습니다.

<details>
<summary>기록이 빠졌을 때</summary>

Codex는 조회할 때 로컬 색인을 읽기 전용으로 열고 현재 폴더에서 시작한 세션의 누락분을 복구합니다. 진행 중인 세션도 포함됩니다. 색인을 읽을 수 없으면 저장된 기록만 표시합니다. 훅과 색인 양쪽에 없는 세션, 종료 훅이 실행되지 않은 Claude Code 세션은 감지할 수 없어 `missing`이 0이어도 빠질 수 있습니다.

</details>

## 검증할 때 주의할 점

- 추적 검사는 요구사항 ID가 테스트와 판정에 연결됐는지 확인합니다. 테스트가 실제로 그 동작을 검증하는지는 리뷰와 실행 결과로 확인하세요.
- 완료 훅은 병합을 차단하지 않습니다. 병합 전에 반드시 통과해야 하는 검사는 저장소의 필수 CI 검사로 지정하세요.
- 기존 버전의 실험 결과와 한계는 [이전 README](https://github.com/skskyy48/magu/blob/v0.9.11/README.md#버전별-효과)에서 볼 수 있습니다.

## 자세한 문서

| 목적 | 문서 |
|---|---|
| 역할과 검토 방식 이해하기 | [설계 노트](.agents/DESIGN.md) · [공통 프로토콜](.agents/PROTOCOL.md) · [코드 리뷰](.agents/skills/code-review/SKILL.md) |
| 테스트와 품질 기준 확인하기 | [테스트 기준](docs/TESTING.md) · [백엔드 검사 도구](.agents/evals/README.md#백엔드-검사-도구) · [코드 냄새](.agents/CODE_SMELLS.md) |
| 하네스 개선하기 | [역할 작성](.agents/skills/agent-creator/SKILL.md) · [회고](.agents/skills/harness-retro/SKILL.md) · [교훈 남기기](.agents/LESSONS.md) |
| 변경 효과 확인하기 | [평가 방법](.agents/evals/README.md) · [버전별 측정 결과와 변경 이력](CHANGELOG.md) |

역할을 수정할 때는 [공통 원본](.agents/agents/)을 고친 뒤 `node .agents/scripts/sync-agents.mjs`로 두 런타임용 파일을 다시 생성하세요.

[이슈 제보](https://github.com/skskyy48/magu/issues) · [MIT 라이선스](LICENSE)
