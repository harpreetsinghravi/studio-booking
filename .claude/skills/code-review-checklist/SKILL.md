---
name: code-review-checklist
description: Factory code review checklist for correctness, standards conformance, maintainability, tests and contract alignment in Angular + Spring Boot apps. Load for code reviews.
user-invocable: false
---

# Code review checklist

**Correctness**
- [ ] Implementation matches the stories and ACs of the slice (read them). Business rules (`RULE-nn`) are enforced server-side.
- [ ] Edge cases: empty inputs, max lengths, concurrent edits (optimistic locking), time zones (UTC in storage).
- [ ] Transactions span the full unit of work. No lazy-loading outside transactions.

**Contract & integration**
- [ ] Endpoints, DTO fields and status codes match `openapi.yaml` exactly. The generated client is up to date and not hand-edited.
- [ ] Error handling end-to-end: ProblemDetail → Angular error interceptor → user-visible message / field errors.

**Standards** (see `angular-standards`, `spring-standards`, `db-standards`, `api-standards`)
- [ ] Folder and layer rules respected (ArchUnit and ESLint boundaries pass).
- [ ] No entities in the API; DTOs are records; MapStruct mappers.
- [ ] Angular: OnPush, signals, typed forms, UI-kit components, no `any`, no inline styles.
- [ ] Migrations immutable and named correctly; indexes exist for new filters and FKs.

**Tests**
- [ ] New logic has unit tests; endpoints have web-slice tests incl. authorization negatives; Must ACs have E2E tests.
- [ ] Tests assert behaviour (not implementation details), are deterministic, and no assertion was weakened.

**Maintainability**
- [ ] Clear names; no dead code, commented-out code or TODOs without a ticket; no duplication of UI-kit functionality.
- [ ] No new dependencies outside the allow-list without justification.
- [ ] Docs updated if behaviour, config or env vars changed.
