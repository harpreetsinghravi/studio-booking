---
name: api-standards
description: Factory REST/OpenAPI conventions (versioning, resource naming, methods, status codes, ProblemDetail errors, pagination, filtering, concurrency, auth). Load when designing or implementing API endpoints or the OpenAPI contract.
user-invocable: false
---

# API standards (condensed)
Full rationale: factory repo `docs/architecture/java-backend-architecture.md` §3.

- **Contract-first:** `docs/design/api/openapi.yaml` (OpenAPI 3.1) is the source of truth. The runtime springdoc output must match it (gate G5). The Angular client is generated from it.
- **Base path:** `/api/v1`. Breaking change → new `/api/v2` alongside. Additive changes are fine.
- **Resources:** plural kebab-case nouns; nest at most 1 level (`/tickets/{id}/comments`). State transitions as explicit commands: `POST /tickets/{id}/close`.
- **Methods/status:** GET 200 · POST 201 + `Location` · PUT/PATCH 200 · DELETE 204 · 400 validation · 401 unauthenticated · 403 forbidden · 404 not found *or not visible to caller* · 409 conflict · 412 stale `If-Match` · 428 missing `If-Match` on update · 422 business-rule violation.
- **Errors:** `application/problem+json` with `type, title, status, detail, instance` + `errors[{field, message, code}]` for validation. Define a shared `ProblemDetail` schema and reference it in every operation.
- **Pagination:** `page` (0-based), `size` (default 20, max 100), `sort=field,asc|desc` (whitelisted fields). Response `{content: [...], page: {number, size, totalElements, totalPages}}`.
- **Filtering:** explicit query params per field + `q` free-text search. No generic query languages.
- **Concurrency:** `version` → `ETag`; updates send `If-Match`.
- **Data formats:** UUID ids; ISO-8601 UTC `date-time`; money as string decimal + currency; enums as UPPER_SNAKE strings.
- **Security in the contract:** every operation lists `x-roles` (allowed roles) and `x-ownership` (rule) extensions. A session cookie security scheme is defined globally; `/auth/login` is public.
- **Naming:** camelCase JSON properties; request DTOs `CreateXRequest`/`UpdateXRequest`, responses `XResponse`, lists `PageXResponse`.
