# Testing (Boot 4.2, JUnit Jupiter 6, Mockito 5, Testcontainers 2)

Sources: Boot 4.0 migration guide (test starters, @MockitoBean, MockMvc/TestRestTemplate changes) · Boot 4.2 release notes (TestRestTemplate deprecated → RestTestClient) · Boot 4.2 reference, Testing > Testcontainers · Spring Security test reference · factory `testing-standards` skill.

## 1. Pyramid
| Level | Tool | Covers |
|---|---|---|
| Unit | JUnit + Mockito (`@ExtendWith(MockitoExtension.class)`), no Spring context | Service rules, state transitions, mappers, validators |
| Web slice | `@WebMvcTest(TicketController.class)` + `@Import(SecurityConfig.class)` + `MockMvcTester`/MockMvc + `@MockitoBean` service | Status codes, validation errors (ProblemDetail shape), JSON contract, **every role's access (positive and negative)**, CSRF required on mutations |
| Persistence slice | `@DataJpaTest` + Testcontainers PostgreSQL (`@AutoConfigureTestDatabase(replace = NONE)`) | Custom queries, specifications, projections, constraints, Flyway migrations apply cleanly |
| Integration | `@SpringBootTest` + `@AutoConfigureMockMvc` (Boot 4 no longer adds MockMvc automatically) or `RestTestClient` (`@AutoConfigureRestTestClient`) + Testcontainers | Main flows end-to-end through security, transactions and DB; N+1 statement-count assertions |
| Architecture | ArchUnit + `ApplicationModules.verify()` | Layer and module rules |

## 2. Testcontainers setup (one container per test JVM, reused across cached contexts)
```java
interface PostgresContainers {
  @Container @ServiceConnection
  PostgreSQLContainer postgres = new PostgreSQLContainer("postgres:18.7-alpine"); // pin the same minor as prod
}
@TestConfiguration(proxyBeanMethods = false)
@ImportTestcontainers(PostgresContainers.class)
class TestcontainersConfig {}
```
`@Import(TestcontainersConfig.class)` on integration tests (the Boot docs recommend `@ImportTestcontainers` or bean-managed containers so cached contexts stay valid). No H2, ever.
Local dev reuses it via `src/test/java/.../TestApplication` (`SpringApplication.from(Application::main).with(TestcontainersConfiguration.class).withAdditionalProfiles("local")`, run with `./mvnw spring-boot:test-run`). Verified 2026-12-20.
- Web slices: `@WebMvcTest` doesn't run `@ConfigurationPropertiesScan` or include `@Configuration` classes. Put `@EnableConfigurationProperties` on the component that needs the properties (e.g. the exception advice), and `@Import` the security config through a public `@TestConfiguration` in the config package.
- `RestTestClient` (Boot 4.2, `@AutoConfigureRestTestClient`) for real-HTTP tests of cookies and sessions. It doesn't keep cookies: pass `SESSION`/`XSRF-TOKEN` explicitly. The JDK client refuses CR/LF in headers, so test header injection with other illegal characters.
- **G4 contract conformance** is `ContractConformanceIT`: it compares springdoc's runtime document with `docs/design/api/openapi.yaml` (operations, operationIds, path/query parameters with type and enum, success codes, request/response schemas structurally) and writes `target/openapi/runtime.yaml`. Drift fails `./mvnw verify`. springdoc documents `ResponseEntity<Void>` as 200, so use `@ResponseStatus(NO_CONTENT/CREATED)`.

## 3. Security in tests
`spring-boot-starter-security-test` (required in Boot 4 for `@WithMockUser`). Use `@WithMockUser(roles = "AGENT")` or a custom `@WithAppUser` annotation that builds the real principal type. Mutations in MockMvc need `.with(csrf())`. Add an explicit test that a mutation **without** CSRF is rejected (403).

## 4. Conventions
- Names: `methodOrBehaviour_condition_expectedResult` or `@DisplayName` sentences. Given/when/then blocks. AssertJ assertions only.
- Tag integration tests `@Tag("integration")`. Surefire runs unit tests and Failsafe runs `*IT`, so G3 can run them separately.
- Test data via builders/factories in `src/test/java/.../fixtures`. Each test owns its data (no reliance on order). Clean with `@Sql` truncate scripts or transactional rollback (not for `@SpringBootTest` with a real HTTP server).
- `Clock` is injected, so tests use `Clock.fixed(...)`.
- Coverage (JaCoCo): services ≥ 80% lines, overall ≥ 70%. Mutation testing (PIT) is optional, in the nightly build.
- Traceability: each acceptance criterion's test carries `@Tag("AC-<id>")` or a `// AC-...` comment, collected into the traceability matrix.
