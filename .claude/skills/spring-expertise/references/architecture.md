# Backend architecture

Sources: Boot 4.0 migration guide (modular starters) · Spring Modulith reference 2.x (docs.spring.io/spring-modulith; Oliver Drotbohm) · Spring Modulith 2.2 RC1/2.1.2 release notes (Boot 4.2 builds, 2026-10-23) · ArchUnit user guide (archunit.org).

## 1. Packages (package-by-feature)
```
com.<org>.<app>
  Application.java
  config/                 # SecurityConfig, WebConfig, OpenApiConfig, JsonConfig, ClockConfig
  common/                 # shared kernel: error/, persistence/ (BaseEntity, auditing), web/ (paging), security/ (CurrentUser)
  auth/                   # login/logout/me, password policy, lockout
  users/                  # user + role admin
  <feature>/              # e.g. tickets/
    TicketController.java  TicketService.java  TicketRepository.java  Ticket.java (entity)
    TicketMapper.java      TicketSpecifications.java   TicketEvents.java (optional)
    dto/  (records: CreateTicketRequest, TicketResponse, TicketSummary, ...)
    internal/ (optional: classes not used outside the feature)
```
Each top-level feature package is a **Spring Modulith application module**. Other modules may use only its root-package public types (service + dto). Sub-packages are internal by default.

## 2. Layer rules (ArchUnit)
- Controller → Service → Repository → Entity. Controllers never touch repositories or entities.
- Entities and repositories are never used outside their own feature.
- A feature calls another feature only through its service API (or listens to its events).
- `common` depends on nothing feature-specific. `config` may depend on anything.
- No `@Transactional` on controllers. No `HttpServletRequest` in services.

## 3. Module boundaries (Spring Modulith)
- `ApplicationModules.of(Application.class).verify()` in a unit test: no cycles, no access to other modules' internals. It runs in G2.
- Cross-feature side effects (e.g., "ticket assigned → notify") use `@ApplicationModuleListener` on domain events, not direct calls, when the caller doesn't need the result.
- Verified 2026-12-20: Spring Modulith **2.2.0** with Boot 4.2.1 (`ApplicationModules.verify()` and `Documenter` pass in the template). `common` is declared `@ApplicationModule(type = OPEN)` so every module may use its sub-packages. Sub-packages that other modules may use (e.g. `users.dto`) need `@NamedInterface("dto")` in their `package-info.java`.
- Generate module docs (`Documenter`) into `docs/design/modules/` at release (optional, cheap).

## 4. Dependencies (pom, Boot-managed versions; no explicit versions except springdoc, mapstruct, archunit, modulith BOM)
Main: `spring-boot-starter-webmvc`, `-security`, `-data-jpa`, `-validation`, `-flyway`, `-actuator`; `org.flywaydb:flyway-database-postgresql`; `org.postgresql:postgresql` (runtime); `org.springdoc:springdoc-openapi-starter-webmvc-ui` 3.x; `org.mapstruct:mapstruct` + processor; `spring-modulith-starter-core`.
Test: `spring-boot-starter-webmvc-test`, `-data-jpa-test`, `-security-test` (these bring `spring-boot-starter-test`), `spring-boot-testcontainers`, `org.testcontainers:testcontainers-junit-jupiter`, `testcontainers-postgresql`, `com.tngtech.archunit:archunit-junit5`, `spring-modulith-starter-test`.
Dev only: `spring-boot-docker-compose` (optional; starts compose services on `local`).
Build: Maven Wrapper (Maven 3.10.2), `maven-enforcer-plugin` 3.7.0 (Java 25, Maven ≥ 3.9, ban duplicate deps, ban Lombok/H2/JUnit 4), Spotless 3.12.0 + palantir-java-format 2.103.0, JaCoCo 0.8.16 (unit + IT merged; 70% overall, 80% for `*Service`), SpotBugs 4.10.5 + FindSecBugs 1.14.0 (`spotbugs:check` in G2/G6), MapStruct 1.6.3 (1.7 is RC). All verified on Java 25 on 2026-12-20. Every SpotBugs exclusion needs a reason comment.

## 5. Configuration
- `application.yaml` + `application-local.yaml`, `-test.yaml`, `-prod.yaml`. Secrets only as `${ENV}` placeholders. Typed `@ConfigurationProperties` records with `@Validated`.
- `spring.threads.virtual.enabled=true` (JDK 24+ removed most `synchronized` pinning, JEP 491). Keep the Hikari pool small (10). Virtual threads don't need a larger pool.
- `server.shutdown=graceful` (default), `spring.lifecycle.timeout-per-shutdown-phase=20s`.
- Structured logging: `logging.structured.format.console=ecs` in prod; MDC `correlationId` from the `X-Correlation-Id` header (generated if absent) and echoed in responses and ProblemDetail.
- Inject a `java.time.Clock` bean. Never call `Instant.now()` directly in business code (testability).
