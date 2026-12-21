# 런타임 도구 대응

Magu 하네스는 Codex와 Claude Code에서 같은 스킬과 에이전트 원본을 사용한다. 스킬과 에이전트 지침에 적힌 도구 이름은 아래 표에 따라 실행 환경의 도구로 바꿔 읽는다.

## 원본과 생성 위치

| 대상 | 원본 | Codex | Claude Code |
|---|---|---|---|
| 스킬 | `.agents/skills/<name>/` | 같은 경로를 읽는다 | `.claude/skills/<name>` → 원본 심볼릭 링크. `fullstack-feature`, `single-layer-change`, `harness-retro`를 연결한다. |
| 에이전트 | `.agents/agents/<name>.md` | `.codex/agents/<name>.toml` (생성) | `.claude/agents/<name>.md` (생성) |
| 훅 스크립트 | `.agents/hooks/` | `.codex/hooks.json` | `.claude/settings.json` |

에이전트는 원본만 고친다. 수정 후 `node .agents/scripts/sync-agents.mjs`로 두 런타임의 정의를 생성하고, `--check`로 동기화 상태를 확인한다. 원본 frontmatter의 `codex_*` 값은 Codex에만, `claude_*` 값은 Claude Code에만 쓰인다. `runtimes`(쉼표로 구분한 `codex`, `claude`)로 생성할 런타임을 제한하며, 생략하면 둘 다 생성한다. `fullstack-feature`와 `code-review`의 역할은 두 런타임에 모두 생성한다. 프로젝트 `code-review` 스킬은 Claude Code 내장 `code-review`와 이름이 겹쳐 `.claude/skills/`에 연결하지 않는다. Claude Code에서는 원본 `SKILL.md`를 읽고 따른다.

## 도구 대응

| 지침의 이름 | Codex | Claude Code |
|---|---|---|
| 역할 생성 (`AgentTool`) | `collaboration.spawn_agent({agent_type, task_name, fork_turns: "none", message})` | `Agent({subagent_type, description, prompt, run_in_background: true})`. 대화를 상속하는 `fork`는 쓰지 않는다. 결과의 에이전트 ID가 메시지 대상이다. |
| 팀 생성 (`TeamCreate`) | `TeamCreate` | 팀 도구가 없다. 팀원을 모두 `Agent(run_in_background: true)`로 띄워 ID를 모은 뒤, 각자에게 동료 ID를 담은 `assignment`를 `SendMessage`로 보낸다. 첫 프롬프트에는 역할과 `task_id`만 주고 `assignment`를 받은 뒤 시작하게 한다. |
| 메시지 (`SendMessage`, `send_message`) | `collaboration.send_message({target, message})` | `SendMessage({to, message})`. 대상은 `Agent` 결과의 에이전트 ID다. |
| 유휴 역할 재호출 (`followup_task`) | `collaboration.followup_task` | 같은 에이전트에 `SendMessage`. 새 `Agent` 호출은 맥락 없이 시작한다. |
| 결과 대기 (`wait_agent`) | `collaboration.wait_agent` | 백그라운드 완료 알림을 기다린다. 알림과 동료 메시지는 다음 도구 호출 때 도착한다. |
| 역할 종료 (`close_agent`, `TeamDelete`) | `close_agent`, `TeamDelete` | 실행 중인 역할은 `TaskStop`으로 멈춘다. 완료된 역할은 정리할 것이 없다. |
| 결과 반환 (`TaskResult`) | 서브에이전트 최종 응답 | 서브에이전트 최종 응답 |
| 사용자 비동기 알림 (`send_message_to_user_async`) | 해당 도구 | `PushNotification`이 있으면 사용하고, 없으면 최종 응답에 남긴다. |
| 동시 실행 설정 | `features.multi_agent_v2=true`, `agents.max_concurrent_threads_per_session=5` | 설정 없음. 한 응답에서 여러 `Agent`를 호출해 병렬로 실행한다. |

## 단일 영역 검토

`single-layer-change`에서 [독립 검토 대상](CHANGE_CLASSIFICATION.md#2-위험과-검토)인 Standard만 `AgentTool`로 `change-reviewer` 한 명에게 첫 호출에서 바로 검토를 맡긴다. Codex는 `agent_type: "change-reviewer"`, `task_name: "change_reviewer"`, `fork_turns: "none"`을 쓴다. 팀 생성이나 동료 배정 없이 `TaskResult`를 기다리고, 수정 뒤에는 같은 역할을 `followup_task`로 이어서 호출한다.

## Claude Code 제약

- 서브에이전트도 `Agent`로 하위 역할을 만들 수 있다. 깊이는 기본 3단계(`CLAUDE_CODE_MAX_SUBAGENT_SPAWN_DEPTH`)다. `fullstack-feature`는 리더 → `feature-pm` → 역할, `code-review`는 리더 → 역할이라 한도 안이다.
- 리더가 PM 대신 역할을 띄워도 Codex와 같은 구조를 지킨다. 팀원에게 동료 ID를 담은 `assignment`를 보내 역할끼리 직접 협의하게 하고, `fullstack-feature` Phase 2에서는 배정된 구현자와 `boundary-verifier`를 동시에 띄우며, `code-review`는 네 리뷰어를 모두 돌린다. 실제 실행에서 리더가 메시지를 중계하고, 검증자를 구현 뒤에 띄우고, 리뷰어를 한 명으로 줄인 적이 있다.
- 동료에게 보내는 `SendMessage`는 실행 중인 역할에는 다음 도구 호출 때 전달되고, 끝난 역할은 기록에서 이어서 깨운다. 그래서 Codex처럼 역할끼리 직접 주고받는다.
- `SendMessage`, `ListAgents`가 지연 로딩이면 `ToolSearch`로 불러온 뒤 쓴다. `tools`를 제한한 역할에도 `SendMessage`와 `ToolSearch`를 넣는다.
- 역할이 세션에 등록되지 않았으면 `general-purpose`에 해당 생성 파일(`.claude/agents/<name>.md`)을 읽고 따르게 한다.
- 도구 제한은 에이전트 frontmatter의 `tools`로 강제한다. Codex는 지침과 `[features]` 설정으로만 제한하며 샌드박스와 승인 정책은 부모 세션에서 상속한다.
- `tools`를 생략한 Claude Code 역할은 세션의 외부 도구(MCP)를 모두 물려받는다. 운영 DB SQL 실행과 메일 보내기도 포함된다. 그래서 `codex_features_off`로 `apps`·`plugins`를 끈 역할은 `claude_tools`도 정해야 하고, `sync-agents.mjs`가 빠진 역할을 실패로 보고한다.
- Claude Code 역할의 모델(`claude_model`)은 [추론 강도](PROTOCOL.md#추론-강도)에 맞춰 `high`는 `opus`, `medium`은 `sonnet`, `low`는 `haiku`로 정한다. 별칭은 각 계열의 최신 모델을 가리킨다.
