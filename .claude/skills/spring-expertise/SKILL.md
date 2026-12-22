---
name: spring-expertise
description: Factory expertise pack for Java 25 + Spring Boot 4.2 backends (Spring Framework 7.1, Spring Security 7.2, Hibernate 7, Jackson 3, Flyway 12, Testcontainers 2, JUnit 6). Boot 4 modular starters, web/API, persistence and transactions (Vlad Mihalcea practices), session + SPA CSRF security, testing, Java 25 idioms, and outdated patterns to avoid. Load for any backend design, implementation or review.
user-invocable: false
---

# Spring expertise pack (v0.2, 2026-12-20; verified against the backend template), pinned to Boot 4.2.x, Java 25 LTS
No official Spring agent skill exists (checked 2026-12-19). Community skills are not vendored because they're unvetted. This pack is built from the primary docs (docs.spring.io, Boot release notes and migration guide, openjdk.org) and recognised experts (Vlad Mihalcea for persistence, Oliver Drotbohm for Modulith, the Spring team docs for security).

If unsure that an API or property exists in Boot 4.2 / Framework 7.1 / Security 7.2, check docs.spring.io before writing it. Boot 4 renamed many things (see "Outdated patterns" below). Never invent APIs.

References:
- [architecture.md](references/architecture.md): packages, layers, module boundaries (Spring Modulith + ArchUnit), dependencies (pom)
- [web-api.md](references/web-api.md): controllers, validation, ProblemDetail, versioning, OpenAPI, Jackson 3
- [persistence.md](references/persistence.md): JPA/Hibernate 7 mapping, fetching, transactions, Flyway
- [security.md](references/security.md): Spring Security 7 session login for the SPA, CSRF, authorization, headers
- [testing.md](references/testing.md): Boot 4 test slices, Testcontainers 2, MockMvc/RestTestClient, ArchUnit
- [java25.md](references/java25.md): language features to use and avoid

## Platform facts (verified 2026-12-19)
| Component | Version / fact | Source |
|---|---|---|
| Spring Boot | 4.2.x. Requires Java 17+; factory pins **Java 25** (`.java-version`, `maven.compiler.release=25`) | Boot 4.2 release notes |
| Spring Framework / Security / Data | 7.1.0 / 7.2.x / 2026.1.0 | Boot 4.2 release notes |
| Flyway / JUnit Jupiter / Mockito / HikariCP | 12.11.0 / 6.1.3 / 5.24.0 / 7.1.0 (Boot-managed; never override) | Boot 4.2 release notes |
| Jackson | **Jackson 3** (`tools.jackson.*`). Annotations stay `com.fasterxml.jackson.annotation`. Jackson 2 is deprecated | Boot 4.0 migration guide |
| Testcontainers | 2.x: `testcontainers-postgresql`, `org.testcontainers.postgresql.PostgreSQLContainer` | Boot 4.2 reference; testcontainers docs |
| Servlet | Jakarta EE 11, Servlet 6.1, Tomcat 11. Undertow removed | Boot 4.0 migration guide |

## Outdated patterns that count as defects
`spring-boot-starter-web` (use `-webmvc`) · `spring-boot-starter-aop` (now `-aspectj`) · bare `flyway-core` without `spring-boot-starter-flyway` · `@MockBean`/`@SpyBean` (removed; use `@MockitoBean`/`@MockitoSpyBean`) · `TestRestTemplate`/`RestTemplate` (deprecated in 4.2; use `RestTestClient`/`RestClient`) · `com.fasterxml.jackson.databind.ObjectMapper` beans (use Jackson 3 `JsonMapper`) · `@JsonComponent` (now `@JacksonComponent`) · `.and()` in the security DSL, `authorizeRequests`, `AntPathRequestMatcher`/`MvcRequestMatcher` (all removed in Security 7) · `WebSecurityConfigurerAdapter` · `javax.*` imports · field injection · Lombok · `org.springframework.lang.Nullable` (use JSpecify `org.jspecify.annotations.Nullable`) · H2 for tests · `ddl-auto=update` · `FetchType.EAGER` · `GenerationType.IDENTITY` on new tables · `enable_lazy_load_no_trans` · Open Session in View · `java.util.Date`.

## Senior-level expectations (do these unasked)
Authorization on every endpoint, with ownership (BOLA) checks in services · validation on every input DTO · consistent ProblemDetail errors · no N+1 (statement-count assertions in integration tests) · pagination with a max page size · optimistic locking on user-edited entities · idempotent, reversible-thinking Flyway migrations · no secrets or PII in logs · structured logs with correlation id · graceful shutdown · tests for the negative paths (401/403/404/409/400).
