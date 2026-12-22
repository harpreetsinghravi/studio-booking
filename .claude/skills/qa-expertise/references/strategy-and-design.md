# Strategy and test design

Sources: Ham Vocke, "The Practical Test Pyramid" (martinfowler.com) · Kent C. Dodds, Testing Library guiding principles ("The more your tests resemble the way your software is used, the more confidence they can give you") · ISTQB Foundation syllabus v4.0 (black-box techniques) · Google Testing Blog (flakiness, test sizes) · Elisabeth Hendrickson, *Explore It!* (charters).

## 1. Where each check lives (avoid duplication)
| Concern | Lowest reliable level |
|---|---|
| Business rules, edge values | BE unit (service) |
| Validation messages, status codes, role access per endpoint | BE web slice |
| Queries, constraints, migrations, N+1 | BE persistence / integration (Testcontainers) |
| UI logic, form schemas, stores | FE unit (Vitest) |
| **User journeys across FE+BE, role-based UI, a11y of real pages** | **E2E (Playwright)**: your main layer |
E2E covers each AC's happy path plus the highest-risk negatives. Exhaustive permutations go lower in the pyramid (raise them with dev agents if they're missing).

## 2. Risk-based prioritisation
Rate each story by impact (data loss, security, money, core flow) × likelihood (complexity, new code, integrations). High-risk stories get: E2E negatives, a cross-browser run, exploratory charters, and an a11y manual pass.

## 3. Test design techniques (apply explicitly; name them in the test plan)
- **Equivalence partitioning + boundary values:** title length 0 / 1 / 120 / 121, due date yesterday / today / tomorrow, page size 1 / 100 / 101.
- **State transition testing:** derive tests from the entity's state machine (valid transitions and every invalid one at least at API level), e.g., ticket open → in progress → resolved → closed; closed → in progress is rejected.
- **Decision tables:** for rules combining conditions (role × ownership × state → allowed?). This is the source for the permission-matrix tests.
- **Error guessing:** double submit, back button after submit, two tabs editing (412), session expiry mid-form, very long unbroken strings, Unicode/RTL names, pasted whitespace, time-zone midnight.

## 4. Exploratory testing (release QA, high-risk slices)
Session-based test management (Jonathan & James Bach, 2000; sheet: `core/templates/qa/exploratory-session.md`): time-boxed charters (30–45 min per session, longer for release), "Explore <area> with <resources> to discover <information>". Record notes, bugs and follow-up charters in `.factory/reports/qa-explore-<date>.md`. Use the Playwright UI mode or a headed browser plus a keyboard-only and screen-reader pass.

## 5. Test data
Seed baseline reference data (roles, categories) via Flyway `local`/test seed. Tests create their own business data **via the API** (fast, independent of UI), with unique names (`T-${testInfo.workerIndex}-${Date.now()}`). Never depend on the order of other tests' data.
