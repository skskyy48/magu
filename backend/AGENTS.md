# 백엔드 작업 규칙

공통 원칙은 [최상위 AGENTS.md](../AGENTS.md), 수용 기준은 [PRD](../docs/PRD.md), 데이터 처리와 복구는 [아키텍처](../docs/ARCHITECTURE.md#8-백엔드-아키텍처)를 따른다.

## 프로젝트 구조

- `src/main/java/<base-package>/` 아래에 `auth/`, `post/` 같은 기능별 패키지를 둔다. 각 기능 안에 필요한 역할 패키지만 추가한다. 여러 기능이 공유하는 오류 응답 형식은 `api/`에 둔다.
- Spring 빈은 `@SpringBootApplication` 클래스가 있는 패키지의 하위에 둔다(기본 컴포넌트 스캔 범위).
- `config/`는 기능의 Spring 설정과 보안 구성을 둔다.
- `controller/`는 HTTP 입력을 변환·검증하고 기능의 조회 코드나 서비스를 호출한다. 기능의 예외 변환(`*ApiErrors`)도 여기에 둔다.
- `dto/`는 API 요청과 응답의 형식을 정의한다.
- `service/`는 여러 규칙이나 저장 작업을 조합하고 트랜잭션 경계를 관리한다. 도메인의 독립 규칙(판정, 상태 전이)은 Spring이나 DB 없이 테스트할 수 있게 작성한다.
- `repository/`는 기능의 DB 조회와 저장을 담당한다. 다른 기능의 데이터는 해당 기능이 제공하는 조회·변경 메서드로 접근한다.
- 애플리케이션 설정은 `src/main/resources/application.yaml`, 마이그레이션은 `src/main/resources/db/migration/`에 둔다. 테스트는 `src/test/java/`에서 기능 패키지를 따라 배치한다.

```text
backend/src/
├── main/
│   ├── java/<base-package>/
│   │   ├── Application.java
│   │   ├── api/ApiError.java
│   │   ├── auth/{config,controller,repository,service}/
│   │   └── <feature>/{controller,dto,repository,service}/
│   └── resources/
│       ├── application.yaml
│       └── db/migration/V1__<설명>.sql
└── test/java/<base-package>/
    └── <feature>/<Feature>ApiTest.java
```

## 경로와 접근 권한

- 브라우저는 `/api/*`로 요청하고 Next.js가 `/api`를 뗀 경로로 전달한다. 백엔드 매핑에는 `/api`를 붙이지 않는다(예: `@GetMapping("/posts")`). [OpenAPI](../contracts/openapi.yaml)는 브라우저 기준인 `/api/...`로 적는다.
- 로그인 없이 쓰는 API는 보안 설정의 `permitAll` 목록에 메서드와 경로를 추가한다. 목록에 없으면 인증 대상이 되어 `401`을 받는다. 공개 범위를 넓힐 때는 익명 요청 테스트를 함께 추가한다.

## Java 작성 규칙

- Java 21과 Gradle Wrapper를 쓰고 기존 코드 스타일(4칸 들여쓰기, Java 표준 명명)을 따른다.
- 빈의 의존성은 생성자로 받고 `final` 필드에 둔다. 싱글턴 빈은 요청 간에 공유되므로 요청별 값은 인자와 지역 변수로만 전달한다.
- 이름은 기능의 의도를 드러낸다(예: `publishPost`, `checkAnswer`). DTO는 `record`로 만들고 응답은 [OpenAPI](../contracts/openapi.yaml)의 필드로만 구성한다.

## 가독성과 재사용

- 계층 책임은 [프로젝트 구조](#프로젝트-구조)를 따른다. 판정·상태 전이 같은 규칙은 컨트롤러가 아니라 서비스나 독립 규칙 클래스에 두고, 한 메서드에는 설명할 수 있는 한 가지 일을 맡긴다.
- 새 클래스·메서드를 만들기 전에 같은 기능 패키지와 `api/`의 기존 구현을 확인한다. 같은 이유로 함께 바뀌는 검증·매핑·SQL은 한 곳으로 모은다.
- 복잡한 조건은 의미 있는 이름의 메서드나 변수로 드러내고, 조기 반환으로 중첩을 줄인다.
- 중간 전달만 하는 메서드, 기능마다 반복하는 검증·변환, 쓰지 않는 코드는 연결된 호출부를 확인하고 정리한다.
- 리팩터링 전후에 기존 동작을 테스트로 확인한다. 변경 검토에서는 관련 클래스 전체의 코드량, 분기의 수와 책임 배치를 함께 본다.

## 입력 검증과 예외 처리

- 필수값·형식·범위는 요청을 처리하기 전에 검증한다. 검증 실패는 기능 예외로 던지고 `*ApiErrors`가 `400`으로 변환한다. 인증 계정은 서버에서 확인하고 보호된 조회와 변경 전에 권한과 소유권을 검사한다.
- 예외 변환은 기능마다 `@RestControllerAdvice(assignableTypes = ...)`로 해당 컨트롤러에 한정해 둔다. 응답 본문은 `api/ApiError`(`code`, `requestId`)로 만들고 HTTP 상태와 오류 코드는 [OpenAPI 공통 오류 계약](../contracts/openapi.yaml)을 따른다.
- 잘못된 JSON, 타입 변환 실패, 필수 입력 누락처럼 컨트롤러 전에 실패하는 요청도 API 테스트에 넣고, 예외 처리기가 MVC의 `4xx`를 `500`으로 바꾸지 않는지 확인한다. [MVC 기본 예외 매핑](https://docs.spring.io/spring-framework/docs/current/javadoc-api/org/springframework/web/servlet/mvc/support/DefaultHandlerExceptionResolver.html)
- 인증·인가 실패는 보안 설정의 `AuthenticationEntryPoint`·`AccessDeniedHandler`가 API 계약 형식으로 반환한다. [인증 정책](../docs/ARCHITECTURE.md#111-인증-및-인가)
- 예상하지 못한 오류는 `requestId`로 추적할 수 있게 서버에 원인을 기록한다. 클라이언트 응답에는 공개 오류 코드와 요청 식별자를 사용하고, 비밀값·세션 토큰·개인정보는 로그에서 제외한다.

## 트랜잭션과 재시도

- 함께 확정할 상태는 한 트랜잭션에서 저장한다. 저장 조건과 재시도는 [데이터 일관성 설계](../docs/ARCHITECTURE.md#83-데이터-접근과-일관성)를 따른다.
- `@Transactional`은 다른 빈이 호출하는 서비스 메서드에 둔다. 같은 빈 안의 직접 호출에는 적용되지 않고, checked exception은 기본으로 롤백하지 않으므로 롤백 조건을 테스트한다. [트랜잭션 설정](https://docs.spring.io/spring-framework/reference/data-access/transaction/declarative/annotations.html)

## 라이브러리와 설정

- 의존성은 `build.gradle`을 기준으로 한다. 라이브러리는 기존 도구로 해결하기 어려울 때만 추가하고, Spring Boot가 관리하는 버전은 BOM을 따른다.
- 스키마 변경은 Flyway 마이그레이션 `db/migration/V<번호>__<설명>.sql`로 추가한다. 이미 커밋한 마이그레이션은 수정하지 않고 다음 번호의 새 파일로 변경한다. 환경별 접속 정보는 외부 설정으로 주입한다.

## 테스트 작성과 실행

- 기능 추가와 버그 수정은 [레드 → 그린 → 리팩터링](../AGENTS.md#tdd)을 따른다. 요구사항을 검증하는 테스트는 `@DisplayName("[post-list-001] ...")`처럼 요구사항 ID로 시작한다. 테스트 이름에 조건과 기대 결과를 드러내고, HTTP 상태·응답 또는 저장 결과처럼 호출자가 관찰할 수 있는 동작을 검증한다.
- 계층을 고르는 기준과 커버리지 사용법은 [테스트 기준](../docs/TESTING.md)을 따른다.
- 판정과 상태 전이는 JUnit Jupiter 단위 테스트로 검증한다. HTTP 입력 검증, 오류 응답과 접근 권한은 Spring Boot Test로, 마이그레이션과 저장 결과는 Testcontainers의 PostgreSQL에서 검증한다.
- API 테스트는 기능 패키지 바로 아래에 `<기능>ApiTest`로 두고, `@SpringBootTest(webEnvironment = RANDOM_PORT)`와 Testcontainers PostgreSQL로 실제 보안 필터와 DB를 거쳐 검증한다. `RANDOM_PORT`에서 서버가 저장한 데이터는 테스트 트랜잭션 밖이므로 테스트에서 정리한다.
- 테스트는 Testcontainers가 PostgreSQL 컨테이너를 띄우므로 Docker가 실행 중이어야 한다. 필요한 환경변수는 [환경 구성](../docs/ARCHITECTURE.md#121-환경-구성)을 따른다.
- 테스트 클래스마다 컨테이너를 띄우지 않는다. 테스트 지원 코드에 컨테이너 하나를 정적으로 두고, 마이그레이션을 마친 데이터베이스를 템플릿으로 한 번 만든 뒤 클래스마다 `CREATE DATABASE <이름> TEMPLATE <템플릿>`으로 새 데이터베이스를 준다. 마이그레이션을 직접 돌리는 테스트에는 빈 데이터베이스를 준다. 데이터베이스는 `@SpringBootTest`보다 먼저 붙는 확장(`@ExtendWith`를 단 애너테이션)에서 고른다. `@Sql(executionPhase = BEFORE_TEST_CLASS)`가 있으면 컨텍스트가 `beforeAll`에서 먼저 뜨므로, `@RegisterExtension`으로는 늦다. 클래스마다 컨테이너를 띄우던 실제 프로젝트에서는 백엔드 테스트가 4분 30초 걸렸고, 바꾼 뒤 1분 30초로 줄었다.
- 공용 컨테이너는 `fsync=off`로 띄우고 `max_connections`를 넉넉히 준다. 캐시된 Spring 컨텍스트마다 커넥션 풀이 같은 컨테이너에 붙어 기본값 100으로는 `too many clients`가 난다. DB를 멈춰 보는 테스트처럼 컨테이너 자체를 다루는 테스트만 자기 컨테이너를 쓴다.
- 제한 시간이나 재시도 간격을 쓰는 코드는 그 값을 생성자로 받게 하고, 테스트에서는 짧은 값을 넘긴다. 운영 값은 별도 테스트 하나로 확인한다. 실제 프로젝트에서 외부 제공처가 멈추는 경우를 운영 기한 그대로 기다리던 테스트 18개가 48초 걸렸고, 기한을 주입한 뒤 3초가 됐다.
- 하네스에서 백엔드를 검사할 때는 `backend/`에서 `python3 ../.agents/scripts/gradle-test.py`를 실행한다. 개별 테스트에는 `--tests '패키지.테스트클래스'`를 붙인다. 같은 작업 트리에서 실행 중인 검사와 별도로 Gradle을 직접 실행하거나 구현을 수정하지 않는다.
- `build.gradle`에 `jacoco` 플러그인을 적용하고 `test`가 `jacocoTestReport`(XML 리포트 켬)로 이어지게 하면, `./gradlew test`가 끝날 때 리포트가 `build/reports/jacoco/test/`에 생긴다. 바뀐 줄이 테스트에 덮였는지는 저장소 루트에서 `node .agents/scripts/diff-coverage.mjs --area backend`로 확인한다.

## 함께 갱신할 문서

- 엔드포인트, 요청·응답, 상태 코드가 바뀌면 [OpenAPI](../contracts/openapi.yaml)와 해당 API 테스트를 함께 갱신한다.
- 인증, 상태 전이, 저장·재시도 기준이 바뀌면 [PRD](../docs/PRD.md)와 [아키텍처](../docs/ARCHITECTURE.md)의 해당 부분을 함께 갱신한다. 테스트 예시와 첨부 자료에는 가상 계정과 테스트 데이터를 사용한다.
