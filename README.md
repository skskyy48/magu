# Magu

[![CI](https://github.com/skskyy48/magu/actions/workflows/ci.yml/badge.svg)](https://github.com/skskyy48/magu/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

Magu는 Codex와 Claude Code를 위한 개발 하네스입니다. 작업의 규모와 위험도에 따라 개발 절차와 검토 방식을 다르게 적용합니다. 간단한 수정은 바로 처리하고, 새 기능은 요구사항 정리, 설계 승인, 테스트, 코드 리뷰를 거쳐 개발합니다.

Next.js와 Spring Boot 프로젝트를 위한 GitHub 템플릿으로 제공합니다.

*Magu is a development harness for Codex and Claude Code, built for Next.js + Spring Boot projects. It applies a different workflow depending on the size and risk of each task. Documentation is in Korean.*

## 주요 기능

- **작업 분류**: 요청을 Quick, Standard, Feature로 나누고 그에 맞는 절차를 적용합니다.
- **설계 승인**: 새 기능은 사용자가 요구사항과 설계를 승인한 뒤에 구현합니다.
- **테스트 우선 개발**: 실패하는 테스트를 먼저 작성하고, 실패와 통과 기록을 남깁니다.
- **독립 검토**: 구현한 에이전트와 다른 에이전트가 코드를 검토합니다.
- **자동 검사**: 요구사항과 테스트의 연결, 리뷰 기록 누락, 설계 범위를 벗어난 변경을 스크립트로 확인합니다.
- **토큰 집계**: 세션별 토큰 사용량을 로컬에 기록합니다.

## 시작하기

Git, Node.js 22.13 이상, Codex 또는 Claude Code가 필요합니다.

1. GitHub에서 **Use this template**을 눌러 저장소를 생성합니다. 템플릿에는 하네스와 문서 양식, CI 설정이 포함되어 있으며 앱 코드는 포함되어 있지 않습니다.
2. [AGENTS.md](AGENTS.md)에 서비스 설명을, [PRD](docs/PRD.md)에 요구사항과 수용 기준을 작성합니다. `### FR-001.`, `#### AC-001-01.` 제목 형식은 검사 스크립트에서 사용하므로 유지해야 합니다.
3. Codex 또는 Claude Code에서 저장소를 열고 훅을 허용합니다. Codex에서는 `/hooks`에서 승인한 뒤 새 세션을 시작합니다.
4. 필요한 작업을 요청합니다. 별도의 명령어는 필요하지 않습니다.

> 게시글 목록에서 제목을 누르면 상세 화면을 열어 줘. 기존 조회 API를 쓰고, 삭제된 글은 목록으로 돌아갈 수 있게 해 줘.

<details>
<summary>기존 프로젝트에 적용하기</summary>

아래 파일을 기존 설정과 비교해 병합합니다. 사용 중인 훅과 기능 기록을 덮어쓰지 않도록 주의하세요.

- `.agents/`, `.codex/`, `.claude/`
- 루트와 `frontend/`, `backend/`의 `AGENTS.md`
- [기록 규칙](_workspace/AGENTS.md), [.gitignore](.gitignore), [CI 설정](.github/workflows/ci.yml)

이전 버전의 Magu로 만든 기능이 있다면 [기존 기능 목록](.agents/scripts/legacy-features.json)에 등록합니다.

</details>

## 작업 분류

| 모드 | 요청 예시 | 진행 방식 |
|---|---|---|
| Quick | “로그인 안내 문구의 오타만 고쳐 줘.” | 수정 후 직접 확인 |
| Standard | “비밀번호를 표시할 때 입력창의 포커스를 유지해 줘.” | 테스트 작성, 구현, 다른 에이전트의 검토 |
| Feature | “기존 API로 로그인 이력 화면을 추가해 줘.” | 요구사항 정리부터 통합까지 전체 절차 |

인증, 개인정보, 데이터 저장·삭제와 같이 위험도가 높은 변경은 `Critical`로 표시하고, 규모가 작아도 전체 코드 리뷰를 진행합니다. 작업 중 범위가 달라지면 다시 분류합니다. 자세한 기준은 [작업 분류 문서](.agents/CHANGE_CLASSIFICATION.md)를 참고하세요.

## 기능 개발 절차

1. **요구사항 정리**: 코드와 문서로 확인할 수 없는 내용을 질문하고, 개발 범위를 사용자에게 확인받습니다.
2. **설계**: 기능에 필요한 API, 화면, DB를 설계하고 사용자의 승인을 받습니다.
3. **구현**: 실패하는 테스트를 작성한 뒤 구현합니다. 프런트엔드는 모의 API로 먼저 개발하고 이후 실제 서버와 연동합니다.
4. **경계 검증**: 구현에 참여하지 않은 에이전트가 API 계약, 실제 응답, 화면 동작이 일치하는지 확인합니다. 문제가 있으면 원인에 따라 구현 또는 설계 단계로 돌아갑니다.
5. **통합**: 전체 테스트와 코드 리뷰를 진행하고 요구사항별 결과를 기록합니다. 코드 리뷰는 구현, 설계, 보안, 정적 분석을 맡은 에이전트 네 개가 나누어 진행합니다.

각 기능의 기록은 `_workspace/features/<slug>/`에 저장됩니다.

| 파일 | 내용 |
|---|---|
| `requirements.json` | 요구사항, 수용 기준, 통과 여부 |
| `DESIGN.md` | 요청 원문, 질문과 답변, 설계 내용, 승인 기록 |
| `INTEGRATION_REPORT.md` | 테스트 및 리뷰 결과, 미해결 문제 |

파일 형식과 단계별 검사 명령은 [작업 기록 문서](_workspace/AGENTS.md)에 정리되어 있습니다.

### 적용 사례

야외 추리 게임 서비스의 게임 상세 화면을 Magu로 개발한 기록이 [examples](examples/README.md)에 있습니다. 백엔드 API, DB 마이그레이션, 화면을 함께 개발했으며 요구사항 커밋부터 통합 보고 커밋까지 28분이 걸렸습니다.

경계 검증에서는 프런트엔드가 잘못된 형식의 응답을 정상으로 처리하는 결함을 발견했습니다. 수정 과정은 [결함 수정 사례](examples/game-detail/FIX_CASE.md)에서 확인할 수 있습니다. 초기 버전의 기록이므로 파일 구성은 현재와 다릅니다.

## 완료 검사

에이전트가 작업을 마치고 `git diff --check HEAD`를 실행하면 [완료 검사 훅](.agents/hooks/post-diff-check.mjs)이 변경 범위에 맞는 검사를 실행합니다.

| 변경 범위 | 검사 항목 |
|---|---|
| 공통 | 역할 파일 동기화, 요구사항 추적, 기능 기록, 문서 경로 |
| 하네스 | 공통 검사, 스크립트 테스트 |
| 프런트엔드, 백엔드 | 공통 검사, 해당 앱에 설정된 타입 검사, 린트, 단위 테스트 등 |
| 공유 파일, 분류하기 어려운 파일 | 구성된 모든 영역의 검사 |

완료 검사는 결과만 알려 주며 병합을 차단하지 않습니다. 병합 전에 반드시 통과해야 하는 검사는 GitHub에서 필수 CI 검사로 지정하세요. 요구사항 추적 검사는 ID 연결만 확인하므로 테스트 내용은 코드 리뷰에서 확인해야 합니다.

<details>
<summary>전체 검사를 직접 실행하기</summary>

일반 터미널에서는 훅이 실행되지 않으므로 스크립트를 직접 호출합니다.

```sh
git diff --check HEAD
printf '%s\n' '{"tool_input":{"command":"git diff --check HEAD"}}' | node .agents/hooks/post-diff-check.mjs --full
```

프런트엔드 검사에는 pnpm이, 백엔드 검사에는 Java 21, Gradle Wrapper, Python 3.9 이상과 파일 잠금을 지원하는 환경이 필요합니다. 새 기능을 통합할 때는 한쪽만 바꿨더라도 [양쪽 전체 테스트](_workspace/AGENTS.md#통합-보고서)를 통과해야 합니다.

</details>

## 토큰 사용량 확인

메인 에이전트와 하위 에이전트의 토큰 사용량을 워크트리별로 집계합니다. 조회할 때는 모델을 호출하지 않습니다.

```sh
node .agents/scripts/local-usage.mjs --report
```

기록은 Git에서 제외된 `.harness/usage/`에 저장합니다. 대화 내용과 명령, 원본 경로는 저장하지 않고 세션 ID는 해시로 바꿉니다.

<details>
<summary>출력 항목과 주의 사항</summary>

| 항목 | 뜻 |
|---|---|
| `total.fresh` | 새로 입력한 토큰. Claude Code의 캐시 생성분을 포함합니다. |
| `total.cached` | 캐시에서 읽은 입력 토큰 |
| `total.output` | 출력 토큰 |
| `sessions` | 하위 에이전트를 합친 메인 세션별 사용량 |
| `missing` | 읽지 못한 기록과 메인 세션이 빠진 그룹 수 |

Codex 훅이 누락한 세션은 조회할 때 로컬 색인에서 찾아 채웁니다. 색인에도 없는 세션과 종료 훅이 실행되지 않은 Claude Code 세션은 확인할 수 없으므로 `missing`이 0이어도 빠진 기록이 있을 수 있습니다.

Git 워크트리에서 Codex를 쓴다면 기본 체크아웃의 [.codex/hooks.json](.codex/hooks.json)을 확인하세요. Claude Code 훅은 [.claude/settings.json](.claude/settings.json)에 있습니다.

</details>

## 측정 결과

하네스를 개선하면서 실제 프로젝트에서 측정한 결과입니다.

| 버전 | 개선 내용 | 결과 |
|---|---|---|
| v0.3 | 요구사항별 근거 작성, 요청하지 않은 기능 제외 | 같은 요청의 변경량 973줄 → 608줄, 소요 시간 36분 → 19분 |
| v0.4 | 수정할 파일을 설계 단계에서 지정 | 평가 과제 통과 1/3회 → 3/3회 |
| v0.5 | 경계 검증 역할 평가 | 결함이 있는 과제 3개에서 모두 결함 발견 |

한 프로젝트에서 적은 횟수로 측정한 결과이며, 하네스를 사용하지 않은 경우와는 비교하지 않았습니다. 작업 규모별로 절차를 나눈 현재 버전은 아직 측정하지 않았습니다. 자세한 내용은 [변경 이력](CHANGELOG.md)과 [평가 방법](.agents/evals/README.md)을 참고하세요.

## 문서

- [설계 노트](.agents/DESIGN.md): 하네스의 설계 배경과 운영 경험
- [테스트 기준](docs/TESTING.md): 테스트 계층과 작성 기준
- [코드 리뷰](.agents/skills/code-review/SKILL.md): 리뷰 절차와 필수 검사
- [런타임 대응](.agents/RUNTIME.md): Codex와 Claude Code의 설정 차이
- [역할 작성](.agents/skills/agent-creator/SKILL.md): 에이전트 역할 추가 및 수정 방법
- [회고](.agents/skills/harness-retro/SKILL.md): 작업 기록을 바탕으로 하네스를 개선하는 절차

에이전트 역할을 수정할 때는 [원본 파일](.agents/agents/)을 변경한 뒤 `node .agents/scripts/sync-agents.mjs`를 실행하세요.

## 기여 및 라이선스

버그 제보와 제안은 [이슈](https://github.com/skskyy48/magu/issues)에 남겨 주세요. 이 프로젝트는 [MIT 라이선스](LICENSE)를 따릅니다.
