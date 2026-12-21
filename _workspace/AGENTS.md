# Magu 작업 기록

기능 작업과 코드 리뷰의 요구사항·설계 승인·검증 기록을 둔다. 공통 원칙은 [최상위 AGENTS.md](../AGENTS.md), 기록을 쓰는 절차는 [풀스택 스킬](../.agents/skills/fullstack-feature/SKILL.md)과 [코드 리뷰 스킬](../.agents/skills/code-review/SKILL.md)을 따른다.

```text
_workspace/
├── features/<slug>/        기능별 요구사항·설계·검증 기록
└── reviews/<review_id>/    코드 리뷰 보고서(REVIEW_REPORT.md)
```

## 기능 폴더

slug는 소문자 영문·숫자·하이픈이다. 새 Feature는 아래 세 파일을 작성한다. 계약·UI·DB 상세 설계가 필요하면 담당자가 해당 명세를 추가한다. [기존 기능 목록](../.agents/scripts/legacy-features.json)은 새 프로젝트에서 비어 있다. 이전 버전에서 전환할 때만 전환 직전 기준 커밋의 기존 기능 slug를 검토해 등록한다. 기존 기능은 옛 형식을 유지하며 새 폴더를 이 목록이나 검사 예외에 넣지 않는다.

| 파일 | 작성 시점과 책임 |
|---|---|
| `requirements.json` | PM이 요구사항과 역할을 기록하고 통합 때 항목별 `Passes`만 갱신한다. |
| `DESIGN.md` | 리더가 원문·문답을 먼저 쓰고 PM이 결정·범위·설계 검토와 사용자 승인 근거를 추가한다. |
| `INTEGRATION_REPORT.md` | PM이 구현부터 경계 검증·TDD를 기록하고 최종 후보의 검토와 요구사항별 판정을 추가한다. |

격리 시험에서 PM을 처음부터 배정하지 않을 때만 리더가 PM의 작성과 통합 판정까지 맡는다. 필수 PM 호출 실패는 생략 근거가 아니다. 사용자가 승인한 범위가 달라지면 해당 구현을 멈추고 재승인을 받는다.

### 요구사항과 설계

- [요구사항 예시](../.agents/skills/fullstack-feature/references/examples.md#requirementsjson)의 항목 구조를 유지한다. 최상위에 `record_version: 2`, `mode: "Feature"`, `required_roles`(배정한 역할명 배열), `risks`(위험 배열, 공통 분류의 고위험이면 `"Critical"`과 구체적인 위험을 포함), `api`(none·existing·changed), `review`(full)를 적는다. 역할은 요구사항 단계에서 예상한 뒤 설계 때 확정한다.
- 기본 구성은 `feature-pm`, 담당 구현자·설계자, API 연동 시 `boundary-verifier`, `test-suite`와 전체 리뷰 네 역할이다. 계약 변경은 `api-designer`, 마이그레이션은 `db-migrator`를 포함한다. 별도 설계자를 배정하면 해당 명세도 남긴다.
- 설계 파일에서 원문 인용은 `## 요청 원문`과 `## 문답`에서만 찾는다. `## 설계 근거`에 역할별 결정과 UI·API·데이터 영향을, 화면 작업은 `## 참고 화면`에 참고 근거를 적는다. `## 검토 기록`에 회차별 결과, `## 수정 대상`과 `## 검증 책임`에 [풀스택 스킬](../.agents/skills/fullstack-feature/SKILL.md#설계-진행)의 ID별 표를 둔다.
- 문서 상단에 `상태: APPROVED`, `contract_rev: <버전>`, `base_rev: <구현 전 SHA>`, `설계 담당: <설계 역할명 또는 leader>`, `승인 근거: <사용자 결정>`을 한 줄씩 적는다. 승인 전에는 PENDING으로 둔다. 승인된 파일과 참조 계약의 SHA-256을 남긴다. 현재 설계 파일 자체는 승인 커밋으로 대조한다.
- 새 기능 초안에는 원문 근거로 시작할 수 있다. 승인 시 모든 활성 항목의 `ac_ids`를 [PRD](../docs/PRD.md)의 유효한 수용 기준에 연결한다. 기존 기준으로 충분하면 PRD를 다시 쓰지 않는다. 신규·변경 기준은 설계와 함께 승인받아 해당 절만 반영한다.
- 승인 직후 구현 전에 요구사항·설계와 승인된 PRD 변경만 커밋한다. 구현자는 그 리비전과 현재 원문·명세를 대조한다. 승인 후 내용을 바꾸면 다시 승인받고 이전 판정을 승계하지 않는다.

### 통합 보고서

상단에 `approval_rev: <승인 커밋 SHA>`, `implementation_rev: <검토한 구현 커밋 SHA>`, `contract_rev: <승인 버전>`을 한 줄씩 적는다. 단계별로 같은 파일에 추가하되 같은 제목을 반복하지 않는다.

| 절 | 형식 |
|---|---|
| `## 요구사항별 결과` | ID · 판정 · 실행 근거. 각 ID는 한 행만 허용한다. 통과·일부 확인·실패·미실행 중 통과만 `Passes=true`다. |
| `## TDD 기록` | ID · 테스트 · 구현 전 단언 실패 커밋과 근거 · 동일 테스트 통과 커밋과 근거. 기존 동작만 확인하면 레드는 ‘회귀 방지’로 시작한다. |
| `## 필수 검사` | 영역 · 명령 · 구현 커밋 · 판정 · 근거. 아래 실행기가 출력한 두 행을 헤더와 함께 그대로 옮긴다. |
| `## 역할별 결과` | 역할명 · 판정(PASS·FIX·MANUAL·INCOMPLETE) · 해당 후보에서 확인한 근거. 필수 역할마다 한 행을 둔다. |
| `## 경계 검증`과 `## 실연동` | API가 있으면 회차 · 판정 · 근거 표와 `redo_count`, `실서버: PASS`(또는 FAIL·미실행·일부 확인)와 `근거: <실제 HTTP·소비자·실행 환경>`을 한 줄씩 남긴다. 목 결과와 구분한다. |
| `## 코드 리뷰` | 전체 리뷰 보고서 링크, 발견·조치와 재검토 판정. Critical은 링크한 보고서에 [고위험 검사 표](../.agents/skills/code-review/SKILL.md#정적-검사-준비)를 포함한다. 기존 리뷰 보고서는 덮어쓰지 않는다. |
| `## 수정 범위와 커버리지` | 검사 출력과 커버리지 표, `테스트 약화: <점검 결과>`. 범위 밖 변경은 `## 범위 밖 변경` 표에 파일과 이유를 적는다. |
| `## 미해결`과 `## 교훈` | 남은 문제와 재발 방지 판단을 각각 기록한다. |

리더는 v2 통합 후보에서 [전체 검사 실행기](../.agents/scripts/run-feature-checks.mjs)를 한 번 실행한다. 프런트만 바뀐 Feature에도 `pnpm test:coverage`와 `./gradlew test --rerun --no-build-cache`가 모두 필요하다. 선택 실행이나 경로별 완료 훅으로 대체할 수 없다. 실패하면 두 행에 각 명령과 후보를 적고 실패·미실행 검사에는 `FAIL`·`미실행`과 사유를 남긴다. 두 검사 모두 통과하기 전에는 모든 항목을 `Passes=false`로 둔다.

성공 시 근거는 각 커버리지 파일의 SHA-256이다. 로컬 통합 검사는 보고서의 표를 실행기가 남긴 `backend/build/magu-feature-checks.md`와 대조한다. 후보 변경, 실행 실패나 로컬 파일 유실 시 다시 실행한다. 빌드 산출물은 커밋하지 않는다. 이력 검사와 CI는 명령·후보·판정·근거 형식을 검사한다.

`review: "combined"`는 별도 시험 저장소에서 `--trial`로만 검사한다. 기존 API를 쓰는 위험 없는 읽기 전용 화면에서만 프런트 구현과 경계 검증을 분리해 배정한다. 겸임 검증자는 경계 판정에 더해 코드 리뷰 절에 `변경 함수:`, `호출자:`, `테스트 약화:`, `코드 판정:`을 한 줄씩 적는다. 현재 CI에서는 이 예외를 허용하지 않는다.

### 단계별 검사

```sh
node .agents/scripts/check-traceability.mjs --brief <slug>
node .agents/scripts/check-records.mjs --mode Feature --slug <slug> --stage requirements
node .agents/scripts/check-scope.mjs <slug> --roles --design
node .agents/scripts/check-records.mjs --mode Feature --slug <slug> --stage design
node .agents/scripts/run-feature-checks.mjs <implementation_rev>
# PM이 통합 보고서에 실행 결과를 기록한 뒤
node .agents/scripts/check-traceability.mjs
node .agents/scripts/check-records.mjs --mode Feature --slug <slug> --base <base_rev>
```

요청받은 단계까지만 검사한다. 설계까지만 진행했다면 통합 결과가 필요 없다. 구현 중 Feature로 승격해도 마지막 명령에 최종 모드와 slug를 전달한다. 기능 기록을 전혀 만들지 않았다면 이 인계가 있어야 누락을 잡는다.

### 이전 형식

이전 형식은 `BRIEF.md`에 요청과 문답을, 다음 파일에 설계·검증 결과를 기록한다.

| 파일 | 작성 | 내용 |
|---|---|---|
| `requirements.json` | `feature-pm` | 요구사항 항목과 근거(`source`·`ac_ids`), 범위에서 뺀 후보(`out_of_scope`). PRD 수용 기준과 테스트를 잇는 추적의 시작점 |
| `API.openapi.yaml` · `DB.md` · `migration.sql` · `UI.md` | 설계 역할 | 기능 단위 API 계약, 저장 구조, 마이그레이션 초안, 화면 설계 |
| `DESIGN_REVIEW.md` | `feature-pm` | 설계 판정, 수정할 파일·심볼(`## 수정 대상`)과 동작별 책임 테스트 계층(`## 검증 책임`). `APPROVED`와 승인 파일의 SHA-256이 현재 파일과 일치할 때만 구현한다 |
| `BOUNDARY_REVIEW.md` | `feature-pm` | 경계 검증 판정, `redo_count`, `## TDD 기록` 표 |
| `INTEGRATION_REPORT.md` | `feature-pm` | 수정 대상 검사 결과와 바뀐 줄 커버리지 표, 코드 리뷰 판정과 후속 과제, 요구사항별 통과·일부 확인·실패·미실행 판정 |

- 판정 용어와 반복 한도는 [공통 프로토콜](../.agents/PROTOCOL.md)을 따른다.
- 기능의 동작을 바꾸면 해당 폴더의 `requirements.json`을 함께 고치고 추적 검사를 실행한다.

```sh
node .agents/scripts/check-traceability.mjs
```

## 의존 관계

- `check-traceability.mjs`가 `requirements.json`의 `ac_ids`를 [PRD](../docs/PRD.md)의 수용 기준과, 요구사항 ID를 `frontend`·`backend` 테스트 이름의 태그와 대조한다. 요구사항 ID를 바꾸면 해당 테스트 이름도 바꾼다.
- [아키텍처](../docs/ARCHITECTURE.md)가 기능별 `API.openapi.yaml`·`DB.md`를 설계 근거로 링크한다. 폴더 이름을 바꾸면 링크를 함께 고친다.

## 주의

- **실제 계약과 스키마의 원본이 아니다.** 공유 API는 [`contracts/openapi.yaml`](../contracts/openapi.yaml), 실제 마이그레이션은 `backend/src/main/resources/db/migration/`이 기준이다. 기능 폴더의 `API.openapi.yaml`·`migration.sql`은 설계 당시 기록이므로 구현 근거로 바로 복사하지 않는다.
- **승인 기록을 손으로 맞추지 않는다.** 승인 뒤 설계 파일을 고치면 `DESIGN.md`(이전 형식은 `DESIGN_REVIEW.md`)를 `PENDING`으로 되돌리고 다시 승인받는다.
- **리뷰 보고서는 덮어쓰지 않는다.** 재리뷰는 새 `review_id` 폴더를 만들고 이전 발견 ID를 연결한다.
