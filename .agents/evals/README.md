# 하네스 eval

하네스 규칙(`.agents/`, `.codex/`, `.claude/`)을 바꿨을 때 결과가 실제로 나아졌는지 같은 과제로 다시 돌려 비교한다. 빠른 eval(`fullstack-feature`의 Phase 1 설계 승인까지)과 경계 검증 역할 eval을 지원한다.

이 저장소는 템플릿이라 과제가 없다. 프로젝트에 하네스를 적용한 뒤 머지된 기능으로 과제 파일을 추가해 쓴다.

## 실행

```sh
node .agents/evals/run.mjs --task <과제 id> [--task <과제 id>] --harness <rev> --trials 3 --record
```

- `--harness`: 평가할 하네스 커밋. 기본값은 `HEAD`다. 커밋된 내용만 쓰므로 바꾼 규칙은 먼저 커밋한다.
- `--trials`: 과제당 실행 횟수. 기본 3회. 결과가 실행마다 달라서 한 번으로는 판단하지 않는다.
- `--parallel`: 동시에 돌릴 실행 수. 슬롯 수인 3이 최대다.
- `--model`, `--effort`: Codex 모델과 추론 강도. 기본 `gpt-6.2-sol`, `xhigh`.
- `--record`: 요약표를 `results/<날짜>-<하네스>.md`에 남긴다. 로그와 산출물은 임시 폴더에 둔다.
- `--out`: 로그(`<과제>-<회>.jsonl`), 채점 결과(`.json`), 새로 생긴 기능 기록(`-feature/`)을 남길 폴더. 기본값은 임시 폴더다. 점수가 이상하면 산출물과 로그를 직접 읽는다.

두 하네스를 비교할 때는 같은 과제를 각 커밋으로 돌린다. 비교하려는 규칙 외의 차이는 두 커밋에 똑같이 맞춘다.

실행 한 번에 빠른 eval은 수십 분이 걸리고 토큰을 많이 쓴다. CI에서는 돌리지 않고, 하네스 규칙을 바꾸는 PR에서 직접 실행한다. CI에서는 과제 실행 없이 스크립트 테스트를 돌린다.

## 과제 파일

`.agents/evals/tasks/<id>.json`에 둔다.

```json
{
  "id": "post-list",
  "purpose": "검증용. 규칙을 고칠 때 보지 않은 과제다.",
  "base": "<기능을 머지하기 직전 커밋 SHA>",
  "prompt": "<사용자가 실제로 보낸 요청 원문>",
  "reference": { "note": "사람이 머지한 커밋 <sha>. 요구사항 5개", "commit": "<sha>", "requirements": 5 },
  "pass": { "maxRequirements": 6 }
}
```

- 과제는 머지된 기능 중 요청 원문이 남아 있고, 범위가 분명하며, 프런트엔드와 백엔드를 함께 바꾸는 것을 고른다.
- 하네스 규칙을 고칠 때 보는 개발용 과제와, 보지 않는 검증용 과제를 나눈다. 개발용 과제의 점수는 그대로 믿지 않고, 하네스의 효과는 검증용 과제로 판단한다.
- 하네스 문서에 과제의 실제 내용(요구사항, 파일명, 심볼)을 예시로 넣지 않는다. 넣으면 에이전트가 정답을 보고 푼다.
- 과제는 바꾸지 않고 추가만 한다. 바꾸면 이전 결과와 비교할 수 없다.

## 역할 eval

빠른 eval은 Phase 1까지만 보므로 구현 뒤 역할이 결함을 잡는지는 재지 못한다. 역할 eval은 실제로 있었던 경계 `FIX`를 과제로 삼아 역할 하나만 다시 돌린다.

```sh
node .agents/evals/run-role.mjs --role boundary-verifier --harness <rev> --trials 2 --record
```

- 과제마다 결함 판과 정상 판을 하나씩 돌린다. 결함 판에서는 `FIX`와 결함 파일 지적이, 정상 판에서는 `PASS`가 통과다. 정상 판은 무엇이든 `FIX`로 판정하는 역할을 걸러낸다.
- 정상 판에서 다른 결함을 찾을 수 있다. 사람이 코드로 확인한 결함은 과제의 `clean.known`에 요구사항과 파일을 적고, 그 지적만 남긴 `FIX`는 통과로 센다. 확인하지 않은 지적은 오탐으로 둔다.
- 그 기능의 `BOUNDARY_REVIEW.md`, `INTEGRATION_REPORT.md`, 리뷰 보고서와 실행 로그는 지운다. 정답이 적혀 있다. 역할은 판정을 `eval-verdict.json`에 남기고 코드를 고치지 않는다. 레드·그린 기록(경계 기준 8)은 지운 기록에 있으므로 판정 범위에서 뺀다.
- `--model`·`--effort` 기본값은 평가할 하네스의 역할 정의(`codex_model`, `codex_effort`)다. 프런트엔드 의존성은 실행 전에 설치하고, `frontend/playwright.config.ts`의 `const port = <번호>;`를 슬롯마다 바꿔 E2E 서버 포트가 겹치지 않게 한다. `run.mjs`와 슬롯을 같이 쓰므로 동시에 돌리지 않는다.

템플릿에는 과제가 없다. 기능을 만들며 경계 `FIX`가 나오면 `roles/boundary-verifier/<과제>.json`으로 추가한다.

```json
{
  "id": "post-list-null-item",
  "role": "boundary-verifier",
  "feature": "post-list",
  "kind": "real",
  "source": "post-list 경계 검증 1회차 FIX. 목록 응답의 null 항목이 렌더링 예외로 이어졌다.",
  "requirements": ["post-list-002"],
  "defect": { "rev": "<결함이 있던 커밋>" },
  "clean": { "rev": "<FIX를 반영한 커밋>", "known": [] },
  "expect": { "files": ["frontend/src/shared/api/index.ts"] }
}
```

- `real`: 결함이 있던 커밋이 남아 있으면 그 커밋을 `defect.rev`로 쓴다. FIX 기록이 첫 커밋에 이미 들어가 결함 커밋이 없는 경우가 많으므로, 경계 검증 중에 후보 커밋을 남겨 두면 과제로 쓰기 쉽다.
- `seeded`: 머지된 커밋에 같은 결함을 되돌려 넣은 패치를 `defect.patch`로 둔다. 결함을 잡은 회귀 테스트도 패치에서 지우고, 패치를 만들 때 원래 회귀 테스트가 결함 판에서 실패하는지 확인한다. 쓰지 않는 함수가 남는 식으로 정적 검사가 답을 알려주지 않게 만든다.
- 하네스 문서가 그 FIX를 보고 규칙이나 예시를 더했다면 그 과제는 개발용으로 본다.

## 진행 방식

1. 과제의 직전 커밋 파일만 꺼내 git 기록이 없는 새 저장소를 만든다. 기록이 있으면 에이전트가 정답 커밋을 볼 수 있다. 저장소는 고정 슬롯 `~/.cache/magu-evals/slot-1`~`slot-3`에 만든다. Codex는 신뢰한 폴더에서만 `.codex/`의 역할과 훅을 불러오므로, 처음 한 번 세 슬롯을 `~/.codex/config.toml`에 `trust_level = "trusted"`로 등록한다. 훅 신뢰 확인은 eval 실행에서만 건너뛴다.
2. 평가할 하네스의 `.agents/`, `.codex/`, `.claude/`, `AGENTS.md`, `_workspace/AGENTS.md`, `docs/TESTING.md`를 덮어쓴다. `frontend/`·`backend/AGENTS.md`는 그 시점 코드를 설명하는 문서라 덮어쓰지 않는다. 과제 정의(`.agents/evals/`)와 스크립트 테스트는 넣지 않는다.
3. 덮어쓴 하네스가 옛 코드와 맞는지 문서 경로 검사를 돌려 `하네스 경로` 열에 남긴다. `fail`이면 하네스가 가리키는 파일 일부가 그 시점 코드에 없다.
4. `codex exec`로 과제의 요청 원문에 eval 지시를 붙여 실행한다. 사람이 없으므로 Phase 0 인터뷰는 생략해 `DESIGN.md`(이전 형식은 `BRIEF.md`)에 요청 원문만 남기고, 사용자 확인은 자동 승인하고, Phase 1 참고 화면은 `해당 없음: eval`로 둔다. 추천 답을 자동 수락하면 요구사항 수가 늘어 인터뷰 이전 결과와 비교할 수 없기 때문이다.
5. `grade.mjs`가 새로 생긴 `_workspace/features/<slug>/`를 채점한다.

## 실제 작업 비교

[일상 작업 사용량](../../README.md#토큰-사용량-확인)은 진행 중인 세션도 포함한다. 전후 비교에는 완료한 독립 작업 하나씩 리더와 하위 세션의 JSONL을 모두 지정한다. 파일은 저장소 밖에 둔다. 아래 두 명령은 모델을 호출하지 않는다.

```sh
node .agents/evals/measure-run.mjs "$leader" "$child"
node .agents/scripts/harness-usage.mjs "$leader" "$child"
```

첫 명령은 첫 요청과 이후 신규 입력, 캐시 입력, 출력, 실행 시간과 역할 호출을 나눠 보여 준다. 리더부터 손자 역할까지 ID와 부모 관계, 대화 상속 여부, 턴 종료를 검증한다. 하위 역할을 쓰지 않았다면 리더 파일만 지정한다. 두 번째 명령은 반복 명령, 지침을 다시 읽은 횟수와 도구 출력 크기를 함께 보여 준다. 두 결과를 더하지 않는다.

1. 같은 제품 커밋에서 문구 수정, 세션 동작 변경, 기존 API를 쓰는 새 화면처럼 범위가 다른 과제를 고른다. 요청 원문, 기대 동작, 필수 검사, 모델과 추론 강도, 의존성과 실행 환경을 고정한다.
2. 기준판과 후보판은 격리된 작업 트리에서 순서를 바꿔 실행한다. 먼저 작은 표본으로 비교하고 추가 모델 호출은 예산을 정한 뒤 진행한다. 사용자 확인을 모의했다면 실제 승인과 구분한다.
3. 역할을 줄이는 실험은 격리된 사본에서만 한다. 승인·인계 대상과 중단 조건을 먼저 고정한다. 필수 역할을 배정하지 못하면 차단으로 기록한다. 제품 브랜치에서 PM 생략과 경계 검증자의 코드 검토 겸임을 켜지 않는다.
4. 지침 발췌를 비교할 때는 원본과 같은 변경을 사용한다. 예를 들어 `node .agents/scripts/single-layer-context.mjs review frontend-ui`의 결과와 원문을 대조한다. diff·호출자·테스트 원본은 양쪽에서 확인한다.
5. 필수 검사와 실제 연동, 결함 수정, 미실행을 먼저 대조한다. 검증이 빠진 실행을 비용 개선으로 채택하지 않는다. 동일한 조건끼리 중앙값과 실패 횟수를 같이 보고한다.

## 백엔드 검사 도구

자격증명이 없는 격리 사본에서 신뢰하는 [검사기](../scripts/backend-review.py)와 [Gradle 초기화 스크립트](../scripts/backend-review.gradle)를 사용한다. Java 21, Python 3.9 이상, Gradle Wrapper와 Java 소스가 필요하다. Gitleaks와 OSV-Scanner를 검증해 PATH에 두고 Maven 오프라인 DB를 준비한다. 검사 결과는 로컬 빌드 디렉터리에만 둔다.

```sh
python3 .agents/scripts/backend-review.py "$base"
```

PMD로 Java 오류와 순환 복잡도를, CPD로 중복을 기준 커밋과 비교한다. 시크릿과 의존성 검사 결과도 따로 확인한다. 도구나 DB가 없으면 성공으로 간주하지 않는다. [고위험 검토](../skills/code-review/SKILL.md#정적-검사-준비)에는 별도로 OWASP 검토를 포함한다.

## 실제 기능 기록 집계

eval은 같은 과제를 다시 돌려 비교하고, `node .agents/scripts/feature-stats.mjs`는 실제로 만든 기능의 기록을 하네스 시기별로 모은다. 요구사항 수와 근거, 설계 반려, 경계 검증의 `FIX`·`REDO`, 테스트 `FIX`, 리뷰·커버리지 기록, 범위 밖 변경과 머지 뒤 `fix` 커밋을 기능별·시기별 표로 낸다. [하네스 회고](../skills/harness-retro/SKILL.md)는 이 표의 0이 아닌 칸에서 시작한다.

- 시기는 기록이 처음 커밋된 시점에 들어 있던 하네스 변경으로 나눈다. 템플릿에는 시기가 없다. 하네스 규칙을 바꿔 머지하면 스크립트의 `defaultEras`에 그 머지 커밋을 더한다.
- 설계 반려는 `DESIGN.md`(이전 형식은 `DESIGN_REVIEW.md`)에서 `CHANGES_REQUESTED`로 끝난 회차 수다. 테스트 `FIX`는 `INTEGRATION_REPORT.md`의 `테스트 FIX <n>회`를 더한 값이다.
- 머지 뒤 `fix`는 커밋의 scope나 메시지에 기능 slug가 있는 것만 센다. 파일이 겹치는지로 추정하면 다른 기능의 수정이 섞인다.
- 통합 판정은 거의 항상 통과로 나와서 품질 신호로 쓰기 어렵다. 경계 `FIX`와 머지 뒤 `fix`를 함께 본다.

## 지표

| 열 | 뜻 | 통과 조건 |
|---|---|---|
| 요구사항 | `requirements.json`의 항목 수 | 과제의 `maxRequirements` 이하 |
| 근거 없음 | `source`와 `ac_ids`가 모두 비어 있는 항목 수 | 0 |
| 설계 상태 | `DESIGN.md` 또는 이전 형식 `DESIGN_REVIEW.md`의 현재 상태 | `APPROVED` |
| out_of_scope | 범위에서 뺀 후보 수 | 참고 |
| 수정 대상(기존/신규) | `## 수정 대상` 표의 구분별 행 수. 표가 없는 하네스는 `-` | 참고 |
| check-scope | `check-scope.mjs --design` 결과 | 참고 |
| 키워드 | 설계 파일에서 재시도·오프라인·동시·중복 등이 나온 줄 수 | 참고 |
| 설계 줄 | `UI.md`, `API.openapi.yaml`, `DB.md`, `migration.sql`의 내용 줄 수 | 참고 |
| 분, 출력 토큰 | 실행 시간과 Codex 출력 토큰 | 참고 |

통과 조건은 하네스 버전과 무관한 지표만 쓴다. 과제의 모든 실행이 통과해야 pass^k 통과다.

## 한계

- 사용자 확인을 자동 승인하므로 사람이 범위를 줄이는 효과는 재지 않는다.
- 옛 코드에 새 하네스를 덮어쓰므로 하네스가 가리키는 파일이 없을 수 있다(`하네스 경로` 열).
- 모델과 버전이 바뀌면 결과도 바뀐다. 요약표에 모델을 남긴다.
- 지표는 숫자라서 설계의 질은 판단하지 않는다. 점수가 이상하면 `--out` 폴더의 산출물을 직접 읽는다.
