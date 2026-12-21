# 풀스택 기능 예시

[풀스택 기능 스킬](../SKILL.md)의 Phase 0과 Phase 1에서 참고하는 가상 기능(`notice-list`, 공지 목록)의 예시다. 형식만 참고하고 내용은 실제 기능에 맞춰 새로 쓴다.

## DESIGN.md

사용자 요청은 "홈에 공지 목록을 보여줘. 공지를 누르면 상세로 가게 해줘."다. 리더는 공지 API와 홈 화면 코드를 먼저 읽고, 코드로 답할 수 없는 결정만 묻는다.

```markdown
# notice-list 인터뷰

## 요청 원문

홈에 공지 목록을 보여줘. 공지를 누르면 상세로 가게 해줘.

덤프: 운영자가 점검 공지를 올려도 사람들이 못 본다. 홈 맨 위가 아니어도 된다.

## 문답

| # | 질문 | 추천 답 | 사용자 답 |
|---|---|---|---|
| 1 | 게시된 공지만 최신순으로 보여 주면 되나요? | 게시된 공지만 최신순으로 보여 준다. | 응 |
| 2 | 공지가 없을 때 섹션을 숨길까요? | 빈 목록 안내를 보여 준다. | 아니, 공지가 없으면 섹션을 숨겨줘. |
| 3 | 조회에 실패하면 기존 오류 안내를 그대로 쓰면 되나요? | 기존 오류 안내를 쓴다. | 응 |

## 미결정

- 읽지 않은 공지 표시: 묻지 않았다. 기본값은 표시하지 않음.

## 체크리스트

| 축 | 다룬 질문 |
|---|---|
| 왜 | 덤프 |
| 성공 장면 | 1 |
| 하지 않을 것 | 덤프(맨 위 고정 안 함) |
| 정한 것과 열린 것 | 미결정 |
| 경계 상황 | 2, 3 |
| 참고물 | 해당 없음 |
```

2번은 사용자가 추천 답과 다르게 답했으므로 그 답이 그대로 `source`가 된다. 1번처럼 추천 답을 수락한 문장은 사용자 확인에서 "추천 답 수락"으로 따로 짚는다.

## requirements.json

`DESIGN.md`의 문장을 `source`로 쓴다. 첫 항목은 요청 원문을, 셋째 항목은 문답 2번의 사용자 답을 `source`로, 둘째 항목은 PRD 수용 기준을 `ac_ids`로 근거를 댄다. 아래는 승인 전 초안이다. 예시 ID는 실제 PRD의 ID로 바꾸고, 승인 시 첫째와 셋째 항목에도 확정한 수용 기준을 연결한다. 새로 작성할 때는 `Passes`가 모두 `false`다.

```json
{
  "feature": "notice-list",
  "record_version": 2,
  "mode": "Feature",
  "review": "full",
  "api": "changed",
  "risks": [],
  "required_roles": ["feature-pm", "api-designer", "ui-designer", "frontend-impl", "backend-impl", "boundary-verifier", "test-suite", "code-reviewer", "design-reviewer", "security-auditor", "static-analyzer"],
  "scope": "공지 목록 API와 홈의 공지 섹션을 연결하고, 공지를 선택하면 상세 경로로 이동한다.",
  "items": [
    {
      "id": "notice-list-001",
      "category": "fullstack",
      "description": "홈을 열면 공지 섹션이 공지 목록 API를 조회하고 게시된 공지의 제목과 게시일을 최신순으로 표시한다.",
      "source": "홈에 공지 목록을 보여줘.",
      "ac_ids": [],
      "test_steps": [
        "게시된 공지 두 건과 미게시 공지 한 건이 있을 때 홈을 열면 게시된 두 건만 최신순으로 나타나고 각 제목과 게시일이 저장된 값과 일치한다."
      ],
      "Passes": false
    },
    {
      "id": "notice-list-002",
      "category": "frontend",
      "description": "공지를 선택하면 해당 공지의 상세 경로로 이동한다.",
      "ac_ids": ["AC-099-01"],
      "test_steps": [
        "홈의 공지 목록에서 공지 하나를 선택하면 주소가 그 공지 ID의 상세 경로로 바뀐다."
      ],
      "Passes": false
    },
    {
      "id": "notice-list-003",
      "category": "frontend",
      "description": "게시된 공지가 없으면 홈에 공지 섹션을 표시하지 않는다.",
      "source": "아니, 공지가 없으면 섹션을 숨겨줘.",
      "ac_ids": [],
      "test_steps": [
        "게시된 공지가 없을 때 홈을 열면 공지 섹션이 나타나지 않는다."
      ],
      "Passes": false
    }
  ],
  "out_of_scope": [
    "공지 목록 조회 실패 시 자동 재시도: 요청과 수용 기준에 없어 기존 오류 안내를 재사용한다.",
    "읽지 않은 공지 표시: 요청에 없다."
  ]
}
```

## 설계 협의

- API → UI · “목록은 루트 배열이고 각 항목은 `id`, `title`, `publishedAt`입니다. 게시된 공지가 없으면 `200 []`입니다.”
- UI → API · “빈 배열과 조회 실패를 다르게 안내해야 합니다. 조회 실패는 공통 오류 형식과 `requestId`로 받을 수 있을까요?”
- API → DB · “게시 여부와 정렬 기준이 되는 컬럼이 무엇인가요?”
- DB → API · “`published_at`이 있는 행만 `published_at` 내림차순으로 읽고, 응답에서는 `publishedAt`으로 내보냅니다.”
