---
name: testing-standards
description: Factory testing standards across Vitest, JUnit/Mockito, Testcontainers, Playwright, axe and k6, including coverage thresholds, naming, tagging and traceability. Load when writing or fixing tests.
user-invocable: false
---

# Testing standards (condensed)
Gates: factory repo `docs/architecture/quality-gates.md`.

| Level | Tool | Must cover | Threshold |
|---|---|---|---|
| FE unit | Vitest (Angular CLI) | stores, services, guards, interceptors, components with logic | stores/services ≥ 80% lines, overall ≥ 70% |
| BE unit | JUnit Jupiter + Mockito + AssertJ | service business rules and edge cases | services ≥ 80%, overall ≥ 70% (JaCoCo) |
| BE web slice | `@WebMvcTest` | every endpoint: happy path, validation 400, 401, 403 role-negative, 404 | 100% of endpoints |
| BE integration | `@SpringBootTest` + Testcontainers PostgreSQL 18 | main flows, migrations apply, ownership isolation (user B can't access user A's data) | every Must story's API flow |
| E2E | Playwright | every Must AC, tagged `@US-nn @AC-nn.m`; role-based scenarios | 100% of Must ACs traced and passing |
| A11y | `@axe-core/playwright` (tags wcag2a/2aa/21a/21aa/22aa) | every page **state** visited by E2E (empty, error, dialog, dark, compact) | 0 WCAG A/AA violations (any impact) |
| Perf (G8) | k6 | key list/detail/create endpoints, ramp to 50 VUs, hold 2 min, ≥ 10k seeded rows | read p95 < 500 ms, write p95 < 800 ms, errors < 1%, checks > 99% |

**Rules**
- Tests are deterministic: no sleeps (use Playwright auto-waits and `expect.poll`), fixed clocks in unit tests, isolated data per test (unique names or transactional rollback).
- Playwright locators: `getByRole`, `getByLabel`, `getByText`. `data-testid` only as a last resort.
- E2E auth: log in once per role **via the API** in a setup project, saving `storageState` (gitignored).
- Flaky = passes only on retry. Fix it in the slice or quarantine it with a waiver. Flaky rate ≤ 2% over the last 20 runs.
- Detailed E2E/a11y/perf practice: `qa-expertise` skill.
- Test names describe behaviour: `should_rejectClose_whenTicketHasNoResolution` / `it('rejects close without resolution')`.
- Never weaken or delete an assertion to make a test pass. Never `@Disabled`/`.skip` without a waiver entry.
- No H2 and no mocking the database in integration tests.
