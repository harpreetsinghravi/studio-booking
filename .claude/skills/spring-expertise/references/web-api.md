# Web layer and API

Sources: Boot 4.2 reference, Servlet web (ProblemDetail, API versioning) · Framework 7.1 reference, MVC API versioning · Boot 4.0 migration guide (Jackson 3) · RFC 9457 · factory `api-standards` skill.

## 1. Controllers
- Thin: `@RestController`, `@RequestMapping("/api/v1/tickets")`, `@Valid @RequestBody` record DTO in, record DTO out. Status via `ResponseEntity` only when not 200 (201 + `Location` on create, 204 on delete).
- Implement the contract exactly (`docs/design/api/openapi.yaml`): same paths, operationIds (method names), schemas and status codes. CI diffs springdoc's output against the contract (G4).
- Paging: accept `page`, `size` (max 100, enforced), `sort` (allow-listed properties only, so clients can't sort by arbitrary columns). Return the factory `PageResponse<T>` record, never Spring's `Page` JSON (unstable shape).
- Concurrency (api-standards): responses carry `ETag: "<version>"`; updates require `If-Match`. Missing → 428, mismatch → 412.
- `@PathVariable UUID id`. Never accept entity ids for things the user doesn't own without a service-level check.

## 2. Validation
- Jakarta Bean Validation on request records (`@NotBlank`, `@Size(max=120)`, `@Email`, `@FutureOrPresent`...). Constraints match the OpenAPI schema. Messages are user-readable.
- Cross-field rules: class-level constraint or a service check that throws a domain validation exception.
- Business-rule failures are not validation errors: 422 (rule violated, e.g. closing a ticket without a resolution), 409 (state conflict, e.g. duplicate). Follow api-standards.

## 3. Errors: RFC 9457 ProblemDetail
- `spring.mvc.problemdetails.enabled=true` + a `@RestControllerAdvice extends ResponseEntityExceptionHandler` that maps:
  `MethodArgumentNotValidException` → 400 with `errors: [{field, message, code}]` · `NotFoundException` (incl. not-visible) → 404 · `ConflictException` → 409 · `BusinessRuleException` → 422 · stale `If-Match` / `ObjectOptimisticLockingFailureException` → 412 `type .../stale-version` · `AccessDeniedException` → 403 · anything else → 500 with a generic detail and `correlationId` (log the stack trace, never return it).
- `type` URIs are stable (`https://<app>/problems/<slug>`) and documented in the contract.

## 4. Versioning
The factory uses a **static `/api/v1` path prefix**. Breaking change → `/api/v2` controllers side-by-side. Framework 7's built-in API versioning (`spring.mvc.apiversion.*`, `@RequestMapping(version=...)`, RFC 9745 `Deprecation`/`Sunset` headers) is available. Adopt it only if an app needs several concurrent versions (ADR required), because a static prefix is simpler for agents and the generated client.

## 5. JSON (Jackson 3)
- Customise via `JsonMapperBuilderCustomizer` beans (not `Jackson2ObjectMapperBuilderCustomizer`). Custom serializers via `@JacksonComponent`.
- Dates are ISO-8601 strings (`Instant`/`OffsetDateTime` → `timestamptz`). `LocalDate` for date-only. Never epoch numbers.
- Enums are serialised as their `name()` and listed in the contract.
- Unknown properties in requests: fail. Set `spring.jackson.deserialization.fail-on-unknown-properties: true` in `application.yaml` (verified in Boot 4.2.1). Use the property, not a `JsonMapperBuilderCustomizer` in a `@Configuration`, because web-slice tests don't load configuration classes.

## 6. OpenAPI (springdoc 3.x)
`/v3/api-docs` and Swagger UI are enabled on `local` only. The contract file is the source of truth. Annotations exist only to make the generated spec match it (`@Operation(operationId=...)`, `@ApiResponse` for error codes).

## 7. Outbound HTTP (if an app needs it)
`RestClient` or `@HttpExchange` interface clients (auto-configured in Boot 4). Set timeouts explicitly. Never use `RestTemplate` (deprecated in Boot 4.2).
