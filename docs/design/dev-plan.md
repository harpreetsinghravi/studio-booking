# Development plan: Studio Booking

Vertical slices in the product-owner's backlog order (agile-delivery). Slice 0 = foundation (pack template, adaptation, branding, CI); slice 1 = walking skeleton. Architect, P7, 2026-12-21.

**Inputs:** `docs/spec/backlog.md` (order, sizes, A1 re-estimate of 17.7 sessions), `docs/spec/04-user-stories.md` (40 stories, 200 ACs), `architecture.md` (§3 modules, §5 concurrency, §11 FR map, §14 open issues), `data-model.md` (migration plan), `api/openapi.yaml` (46 operations), ADR-001..007, `ux/navigation.md` and `ux/pages/SCR-01..17`, pack `stacks/angular-spring-postgres` (`stack.yaml`, template, `core/scripts/apply-pack.mjs`, `scripts/gate.sh`, `scripts/lib/traceability.mjs`, `ContractConformanceIT`), all read 2026-12-21.

**Direction-independent.** The client chooses art direction A, B or C at A2. No slice depends on the choice: every screen's structure, states, routes and tests come from the page specs. The direction only changes the token set and the art-directed CSS of SCR-01, SCR-02 and SCR-08, which slice 0 loads from `ux/tokens.md` for the chosen direction. The back office uses the same Material 3 mapping whatever the choice.

**Exception, only if direction C is chosen (design-critic A2, D5):** C is dark on the public side. The Material-based customer screens SCR-03..07, SCR-09 and SCR-10 then need a **dark Material 3 theme** (dark palette mapping, contrast re-check of form fields, error and focus states, and the axe states for those screens), while the back office stays light. That is about **+0.2–0.4 session ⚠️ judgement**, landing in 0a (theme) with small touch-ups in 2a and 4a. A and B need no second theme. The cost is included in the A2 re-estimate (§1.1) as a conditional line.

## 1. Summary

| Slice | Goal | Stories | ACs | Endpoints (new ops) | Migrations | Screens | Size (expected sessions) |
|---|---|---|---|---|---|---|---|
| **0** Foundation | The pack runs as Studio Booking. Staff can be invited, sign in and out, reset passwords and be deactivated. Emails are caught by Mailpit. CI and gates are green | 6 (5 Must, 1 Should): US-01, 02, 03, 06, 04, 05 | 27 | 13 | 5 V + 1 R | Shells, SCR-04, 06, 07, 15, 17 | L, split 0a + 0b (1.42) |
| **1** Walking skeleton (M3) | Staff create a class, and it shows on the public schedule and details page with seats left and the cancel-by time | 8 (6 Must, 2 Should): US-08, 09, 10, 11, 12, 07, 13, 14 | 36 | 8 | 1 V | SCR-01, 02 (info), 10, 11, 12 | L, split 1a + 1b (1.92) |
| **2** Booking and cancellation | Customers sign up, choose a password through the emailed link, sign in, book (never overbooked), see and cancel bookings. Staff see the roster and cancel for a customer | 10 (all Must): US-40, 15, 16, 17, 18, 19, 20, 21, 22, 23 | 49 | 9 | 2 V + R v1 | SCR-02 (booking), 03, 04 (customer), 07 (sign-up), 08, 10 (content), 13 (bookings) | L, split 2a + 2b + 2c (2.63) |
| **3** Waitlist, class changes, attendance (M4) | Full classes have a fair waitlist with automatic promotion and a cut-off. Staff change capacity, cancel classes, see waitlists, mark attendance and book for customers | 9 (8 Must, 1 Should): US-26, 28, 27, 29, 30, 31, 32, 33, 24 | 59 | 9 | 3 V + R v2 | SCR-01/02/08 (waitlist), 11/12/13 (cancel, capacity, waitlist, attendance), 14 | L, split 3a + 3b + 3c (2.71) |
| **4** Account and privacy | Customers correct, download and close their data. Retention runs daily (anonymise, warn, delete). Email and password change | 7 (5 Must, 2 Should): US-37, 36, 25, 38, 39, 34, 35 | 29 | 7 | 1 V | SCR-05, 09, 16 | L, split 4a + 4b (1.38) |
| **Total** | | **40** (34 Must, 6 Should) | **200** | **46** | **12 V + 3 R** (R__booking_invariants twice) | 17 | **10.06** |

The estimates are the A1-approved work-package figures (backlog.md, WP4..WP7a). Splitting them into increments (§2) is ⚠️ judgement, weighted by story units plus each increment's foundation work. Release review, UAT and deploy-prep (WP8–WP10) follow slice 4 and are not slices. **The 10.06 sessions do not cover all of the per-increment review overhead of §2; §1.1 adds it.**

### 1.1 Re-estimate for A2 (A2 fix round 1, design-critic finding D5.3)
Same method and units as backlog.md "Re-estimate for A1": **factory sessions**, three-point per package, E = (O + 4M + P) / 6, σ ≈ (P − O) / 6, uncalibrated. backlog.md is A1-approved and is not edited; this note restates the total for the owner at A2.

**What the A1 work packages already include** (proposal §5, accessed in the app repo 2026-12-21):
- **The review loop, once per slice.** The proposal states: "The review loop (code, security, design and a11y reviews, fixes by a different agent, re-review) is included in each slice package." WP4–WP7a were re-estimated at A1 with the same method, so each slice package carries one pass of the loop. The review work that scales with code (reading and fixing the slice's code) is inside those packages, whatever the number of passes.
- **Retrospectives** sit in WP10 ("status updates, M3/M4 demos, retros, usage and metrics reports"), at slice granularity.

**What they do not include:**
- **7 extra loop passes.** This plan runs the loop per increment (12 passes: §2), not per slice (5). Each extra pass has a fixed cost that does not shrink with a smaller increment: a full gate run (Testcontainers, E2E, axe), starting the design/a11y auditor, the code and security reviewer, the fixer and the re-reviewer with fresh contexts and handoff files, at least one re-review round, plus that increment's micro-retro and metrics record. The extra passes are the second and later increments of each slice: 0b, 1b, 2b, 2c, 3b, 3c, 4b.
- **6 exploratory QA sessions** (0a, 2b, 2c, 3a, 3b, 4a; §12). They are not named in the proposal or the A1 re-estimate. Each is time-boxed, with a charter, and turns its findings into bugs or tests; fixing the defects it finds goes through the loop and is not counted again here.

| Overhead package (per increment, then total) | Count | Per increment O / M / P | Total O | M | P | Expected | σ |
|---|---|---|---|---|---|---|---|
| Extra review-loop pass (gate, design/a11y audit, code + security review, fixes by a different agent, re-review, micro-retro, metrics) | 7 | 0.05 / 0.10 / 0.20 | 0.35 | 0.70 | 1.40 | 0.76 | 0.18 |
| Exploratory QA session (HR increments) | 6 | 0.05 / 0.10 / 0.20 | 0.30 | 0.60 | 1.20 | 0.65 | 0.15 |
| **WP-R Review overhead (new)** | 13 | — | **0.65** | **1.30** | **2.60** | **1.41** | **0.33** |
| *Conditional: dark Material theme, only if direction C is chosen* | 1 | — | 0.2 | 0.3 | 0.4 | 0.30 | 0.03 |

Per-increment figures are ⚠️ judgement (no calibrated factory data yet). σ for WP-R treats its 13 items as fully correlated, like the A1 method's packages.

**Restated total (directions A or B):**
- Build (WP4–WP7a + WP-R): 10.06 + 1.41 = **11.47 sessions**.
- Whole project: 17.67 + 1.41 = **about 19.1 sessions** (A1: 17.7).
- Range E ± 2σ with σ = √(1.30² + 0.33²) = 1.34: **about 16.4–21.8, i.e. about 16–22** (A1: 15–20).
- Realistic upper bound with correlated errors (Σσ, as at A1): 2 × (4.01 + 0.33) = 8.7, so 19.1 ± 8.7 = **about 10–28; treat 28 as the worst case** (A1: 26).
- If direction C is chosen: add 0.3 (about 19.4 expected; worst case still about 28).

Against A1: +1.4 sessions (+8%) expected; the expected value stays inside A1's 15–20 range, but the top of the range rises from 20 to 22 and the worst case from 26 to 28. The price stays $0. Levers for the owner: drop the Should stories (about −1.3 sessions, backlog.md), which brings the expected total back to about 17.8. Running the loop once per slice instead of per increment would save most of WP-R, but increments would then be merged to `main` before any independent review, against the owner's per-feature review rule (§2 "Review loop"); it is **not recommended**.

**Change proposal 1 (2026-12-22, with CR-1):** about +0.8 session (0.4 to 1.5; judgement ⚠️): 0.69 for the work (change-proposal-1.md §6) and 0.11 for the extra review pass of 1a-fix (§1.1: 0.05 / 0.10 / 0.20). So about 19.1 becomes about 19.9 expected sessions, inside the 16–22 accepted at A2. The table in §1 keeps the A1 figures. The work is placed in 1a-fix (§5), 1b, 2a, 2c, 3a, 3c, 4a and 4b.

**Change proposal 2 (2026-12-23, with CR-2):** about +1.2 sessions (0.6 to 2.2; judgement ⚠️), one review pass included (change-proposal-2.md §8). So about 19.9 becomes about 21.1 expected sessions, inside the 16–22 accepted at A2. The table in §1 keeps the A1 session figures. The work is placed in 2a-fix (§6), 2c and 4b. Finishing 2a and 2a-fix as one pull request saves some review and gate work; the saving is not measured and not subtracted.

**Change proposal 3 (2026-12-25, updated 2026-12-26):** about +0.95 session (0.5 to 1.7; judgement ⚠️), all but the waiting people of a cancelled class (3c) in 2c-fix: 0.15 for the account check, 0.15 for the limit on booking and joining (with CR-3), 0.40 for the icons, emails and link page, 0.15 for the open points of 3a and 3b, 0.10 for the review pass. So about 21.1 becomes about 22.05 expected sessions, and the range moves from the accepted 16–22 to **about 19–25** (22.05 ± 2σ, σ = 1.34 as in §1.1). The expected total is now just above the top of the accepted range. Moving D2 from 2c to 3c adds nothing. The lever, if the total runs over: the Should stories (about −1.3 sessions, §15).

## 2. How the plan is run
**Flow (agile-delivery):**
- WIP 1, worked in the order of §1.
- States per increment: `ready → contract → build (BE ‖ FE) → integrate → verify (E2E) → review → done`.
- The contract is already complete, so "contract" means generating the client and checking the delta. Any change follows the contract-change rule: edit `openapi.yaml`, add a changelog entry, flag breaking changes.
- Each slice's goal is fixed once its first increment starts.

**Why slices are split into increments.** Every slice is larger than one agent session (1.4–2.7 expected), and the readiness rule caps a unit of work at one session. Each slice is therefore cut into increments (0a, 0b, 1a, …) of about 0.6–1.0 session. Each increment:
- is vertical (UI + API + DB + tests);
- passes `scripts/gate.sh slice` on its own;
- is merged by its own PR.

**Gate scope (OI-9, implemented by the factory in commit bb8a17c; factory `docs/architecture/quality-gates.md` §2b).** The increments, their stories, ACs and operationIds live in **`docs/design/slice-scope.yaml`**, the single source of truth. It is committed, approved with A2 and immutable after it. The **current increment** is `increment:` in `.factory/state.yaml` (set with `state.mjs set <app> increment=<id>`), never in the scope file. The `slice`, `pr` and `merge` gates check the cumulative scope (every increment up to and including the current one): G7-trace requires passing tests only for in-scope Must ACs, and G5-runtime tolerates "in the contract but not implemented" only for operationIds outside it. `release` checks everything. §14 is a pointer to that file, not a copy.

The slices stay the backlog's slices, milestones and product-owner review units. The order is the backlog order, with no re-ordering. The only dependency handling is the **carried ACs** below.

**Carried ACs (unavoidable technical dependencies).** A story is built in exactly one slice. Sixteen ACs land in a later increment, all but AC-18.10 because they need a capability from it. Each such AC is tagged and tested where that capability lands, and is accepted at that slice's review. AC-26.10 and AC-31.5 (CR-3) aren't carried: they stay under 3a and 3b, their stories' increments, but are built in 2c-fix, because CR-3 came after both were built.

| AC | Story (built in) | Needs | Tagged and accepted in |
|---|---|---|---|
| AC-01.5, AC-03.8 (an unfinished customer sign-up blocks no invitation; added by CR-2) | US-01, US-03 (0a) | customer sign-up | 2a |
| AC-02.1 (lands on the back-office class list) | US-02 (0a) | SCR-11 class list | 1b |
| AC-02.5 (customer refused the class list, no roster data) | US-02 (0a) | `GET /staff/classes` | 1b |
| AC-04.1 (past classes still show "Mira Chen") | US-04 (0b) | classes | 1a |
| AC-04.3 (refused: teaches an upcoming class) | US-04 (0b) | classes (`TeachingSchedule`) | 1a |
| AC-06.7 (a completed reset ends the sign-in lock; added by CR-1) | US-06 (0b) | customer accounts; the lock change itself is built in 1a-fix and tested there with staff accounts | 2a |
| AC-09.2 ("Full" **and an option to join the waitlist**) | US-09 (1a) | waitlist join | 3a |
| AC-12.1 (edit with 5 bookings, **no email to the 5 customers**) | US-12 (1b) | real bookings and customers | 2b |
| AC-14.2 (delete refused, **offered to cancel the class**) | US-14 (1b) | class cancellation | 3b |
| AC-18.10 (too many bookings; added by CR-3) | US-18 (2b) | nothing: 2b was merged before CR-3 | 2c (built in 2c-fix) |
| AC-19.2, AC-19.3 (waitlist offered / not offered after "just filled up") | US-19 (2b) | waitlist UI | 3a |
| AC-20.1 (My bookings shows "Waitlist position 2") | US-20 (2c) | waitlist entries | 3a |
| AC-20.2 (attended class under past items with its status) | US-20 (2c) | attendance marks | 3c |
| AC-28.9 (… **by 16:35 the entry is Not promoted**) | US-28 (3a) | waitlist-closure job | 3b |

Each AC whose "Given" state can be reached directly (for example "has 8 of 8 booked and 2 waiting" in AC-11.1, or "has 1 Confirmed booking" in AC-12.3) is tested in its own slice. Its fixture sets `classes.confirmed_count` and `waiting_count` directly, because no triggers exist yet. **Increment 2b replaces those counter fixtures with real bookings** (test-data builder `aClassWithBookings(n)`), so no test relies on counters that disagree with rows once the triggers exist.

**Definition of Done per increment:**
- The G1–G7 slice set passes.
- Every AC in scope has a passing tagged test (`@AC-nn.m` in Playwright, `@DisplayName("AC-nn.m …")` in JUnit).
- `docs/spec/traceability.md` is regenerated.
- README, `.env.example` and runbook notes are updated where behaviour, configuration or environment changed.
- The PR is merged to `main`.

A slice is done when its last increment is done **and** the product-owner has accepted it with evidence (gate report, AC-tagged results, screenshots). Nothing is "done except tests".

**Review loop (owner feedback: every slice).** Each increment goes through:
1. Gate.
2. a11y and design audit of the touched screens: axe states plus a design-critic pass against the page spec and the chosen direction.
3. Independent code review: the code-review and security checklists.
4. Fixes by **a different agent** from the author.
5. Re-review until clean.

High-risk increments (marked **HR**) also get a time-boxed **exploratory QA session** with a charter. Findings become bugs or new tests before the increment is done. Then a micro-retro (≤ 10 lines) is appended to `.factory/retro.md`, and flow metrics are recorded in `registry/metrics.yaml` (start, finish, cycle time, fix iterations, first-pass gate result).

**Cost of the loop.** The per-increment session figures in §4–§8 are the A1 slice packages split up; they carry one loop pass per slice (proposal §5) but not the 7 extra passes, the 6 exploratory sessions or the extra micro-retros. Those are costed separately as WP-R in §1.1 (+1.41 sessions expected).

**Test rule for time.** The server clock can't be moved in E2E. Every time-boundary AC is therefore tested as a backend integration test with the `MutableClock` bean (±1 s around the line, ADR-003). E2E uses classes far enough in the future and covers the user-visible flow. Concurrency ACs are Testcontainers ITs (ADR-001). E2E data is created through the real API: customers by sign-up plus a password set through the link read from Mailpit, and staff by invitation plus Mailpit. Each test uses unique addresses (`ana+<run-id>@example.com`), so parallel tests never read each other's mail.

**Activity data from day one (RULE-17, FR-96).** `last_sign_in_at` is written from 0a and `email_confirmed_at` from 2a. `last_booking_at` (in the booking transaction's conditional UPDATE) is written from 2b. Slice 4's retention rules therefore see correct history for every account created earlier.

## 3. Before slice 0 (readiness)
| Item | Owner | Blocking? |
|---|---|---|
| A2 approved. `apply-pack.mjs` refuses without a valid A2 record | Owner | Hard stop |
| Direction A/B/C chosen; Q-UX-2 (placeholder studio name), Q-UX-3/4 (Visit and Booking-rules pages) and OI-7 (class list tabs) answered at A2 | Owner | Direction: yes (tokens in 0a); others: before 1b |
| **OI-9: gate scope for incremental delivery** (§10). **Resolved by the factory** (commit bb8a17c, quality-gates.md §2b): `docs/design/slice-scope.yaml` (approved with A2) plus `increment:` in `.factory/state.yaml`. Before the 0a gate the orchestrator sets `increment=0a` | Orchestrator | No longer blocking; set the increment before the 0a gate |
| Java package: `com.example.studiobooking`. `architecture.md` writes `com.<org>.studiobooking`; `example` is the reserved domain the app already uses for all sample data. If the owner wants a real reverse domain, change it here: moving packages later touches every file | Owner (default applies if silent) | No |
| UX conflicts C-1..C-4 (§11) filed in `docs/design/open-issues.md` and settled at the A2 review | Orchestrator | C-1 before 0a |

## 4. Slice 0: foundation
**Goal:** Studio Booking runs from one `docker compose --profile full up` with Mailpit. The first admin is invited from configuration, staff are invited and managed, everyone can sign in, sign out and reset a password, and every gate in the slice set is green on the real app.
**Dependencies:** A2; `increment=0a` set in `.factory/state.yaml` (OI-9); direction chosen. No external services (Mailpit is local, A1-approved).

### 0a: pack, accounts, first admin, sign-in, invitations (≈ 0.85 session) **HR** (threats S-1, S-3, S-4, E-1)
**Stories (backlog order):** US-01, US-02, US-03.
**ACs:** AC-01.1..01.4, AC-02.2, 02.3, 02.4, 02.6, AC-03.1..03.7 (15). AC-02.1 and AC-02.5 are carried to 1b.

**Apply the pack** (factory repo root; on a slice branch so `main` never holds the template's `create_users` migration; `apply-pack` commits on the current branch):
```bash
git -C /Users/harpreetsingh/workspaces/factory-apps/studio-booking switch -c slice-0a/foundation
cd "/Users/harpreetsingh/workspaces/Software Factory"
node core/scripts/apply-pack.mjs /Users/harpreetsingh/workspaces/factory-apps/studio-booking \
  --pack angular-spring-postgres --java-package com.example.studiobooking
```
- **Modules:** `auth` is kept (not optional). `user-admin` is **kept and adapted**, per stack-decision §4 and ADR-004. So there is **no `--without`**, and no module is dropped.
- The app's own `docs/design/api/openapi.yaml` wins over the template's (`apply-pack` protects `docs/design`). The template's `/users` paths are therefore never copied, and the template code that serves them must be adapted in this increment.
- Then run the printed post-steps in the app root:
  ```bash
  cd frontend && npm ci --no-audit --no-fund && npx prettier --write "src/**/*.{ts,html,scss}"
  cd backend && ./mvnw -B -q -ntp spotless:apply
  ```
- Also run `cd frontend && npm run api:generate`. The module post-step that normally does this only runs for removed modules, and the app's contract differs from the template's.
- The build is expected to be red until the adaptation below compiles.

**User-admin adaptation (ADR-004, stack-decision §4):**
| Template (`com.example.app` → `com.example.studiobooking`) | Becomes |
|---|---|
| `users/User`, `UserRepository`, `UserStatus`, `Role`, `UserAccounts`, `LoginOutcome`, `PasswordPolicy` | `accounts/Account`, `AccountRepository`, `AccountStatus` (role-dependent), `Role` (CUSTOMER, TEACHER, ADMIN), `AccountCredentials`, `LoginOutcome`, `PasswordPolicy` (15–64, new blocklist) |
| `users/UserController`, `UserService`, `UserMapper`, `UserSpecifications`, `dto/*` | `staff/StaffAccountController` (`/api/v1/admin/staff-accounts`), `StaffAccountService`, `StaffAccountMapper`, `StaffSpecifications` (`role IN ('TEACHER','ADMIN')` hard-coded, FR-90). `CreateUserRequest` → `InviteStaffRequest` (no `initialPassword`). `UpdateUserRequest` and the free status edit are removed. Role change returns in 0b as `PUT …/role` |
| `users/BootstrapAdmin` (email + password env) | `staff/FirstAdminInvitation` on `ApplicationReadyEvent` (FR-73). `APP_ADMIN_EMAIL` only. Create or reuse an Invited ADMIN and issue a fresh SET_PASSWORD link while no Active admin exists. Refuse (ERROR log, no PII) if the email belongs to a customer or another staff account |
| `V202612200910__create_users.sql` (+ `user_roles`) | Deleted in the same change and replaced by `V…__create_accounts.sql`. Nothing has been merged and no shared database exists, so no expand/contract is needed (data-model.md) |
| `SecurityConfig` `/api/v1/users/**` → ADMIN | `/api/v1/admin/**` → ADMIN, `/api/v1/staff/**` → STAFF, `/api/v1/me/**` → CUSTOMER, the public `permitAll` list of architecture §4.2, everything else `denyAll`. Authorities: TEACHER → `ROLE_TEACHER` + `ROLE_STAFF`; ADMIN → `ROLE_ADMIN` + `ROLE_STAFF` |
| `AccountAuthenticationProvider` with `failed_login_attempts`/`locked_until` | FR-15 eligibility (Active or Unconfirmed customers, Active staff; since CR-2 Active customers only), dummy-hash timing kept, lockout moved to `auth.AbuseLimiter` (ADR-007) |
| Users tests (`UserApiIT`, `UserControllerTest`, `UserServiceTest`) | `staff/StaffAccountApiIT`, `…ControllerTest`, `…ServiceTest` |
| `frontend/src/app/features/users`, route `admin/users`, nav item "Users" | `features/admin` (Sheriff tag `feature-admin`) with SCR-15 at `/office/staff` (`roleGuard('ADMIN')`), nav group "Studio › Staff accounts" (navigation.md §2) |
| `e2e/tests/users` | `e2e/tests/staff` |
| `application.yaml` `app.bootstrap.admin-password`, `server.servlet.session.timeout: 30m` | Removed; `60m` (NFR-11) |
| `.env.example`, `docker-compose*.yml`, README: `APP_ADMIN_INITIAL_PASSWORD` | Removed everywhere. The new variables of architecture §12 are added with dummy values |

**Other foundation work in 0a:**
- **nginx X-Forwarded-For override (OI-2; pack defect).** In `frontend/nginx/proxy.inc`, replace `proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;` with `proxy_set_header X-Forwarded-For $remote_addr;`, so the header is overwritten, not appended (ADR-007 §3).
  - Test: `ClientIpForgeryIT` sends `X-Forwarded-For: 203.0.113.7` through the gate stack, and the limiter keys on the real peer.
  - ⚠️ On Docker Desktop for Mac every published-port client may reach nginx from the same gateway address, so the 30-per-IP limit behaves like a shared limit in the localhost pilot. That is acceptable before A4.
  - At A4 the Caddy edge sits in front of nginx. nginx must then take the client address from Caddy with the `realip` module (`set_real_ip_from` Caddy's network) before overwriting. That goes on the deploy-prep checklist.
  - The orchestrator raises the pack fix.
- **First-admin bootstrap for E2E and k6 through Mailpit (OI-3).** The gate script reads `APP_ADMIN_INITIAL_PASSWORD` from `.env.example` (`admin_password()`, `scripts/gate.sh` line 43), and that variable is removed. Add `scripts/lib/bootstrap-admin.mjs`, which the gate runs once after `stack_up`:
  1. Find the newest set-password email for `APP_ADMIN_EMAIL` in Mailpit: `GET /api/v1/search?query=to:"owner@example.com"`, falling back to `GET /api/v1/messages` filtered on the To address, then `GET /api/v1/message/{id}` for the text body. The Mailpit endpoints were verified in its OpenAPI document. ⚠️ Search by a full address, and the body field name, are not confirmed by the docs; the script falls back to client-side filtering.
  2. Parse `#token=…` from the link.
  3. `GET /api/v1/auth/csrf`, then `POST /auth/link-checks` (expect VALID), then `POST /auth/password-sets` (SET_PASSWORD) with a random 32-character password from `crypto.randomBytes`.
  4. If the admin is already Active (a kept gate stack, `GATE_KEEP_STACK=1`), request a reset, read the RESET_PASSWORD email and set a new password instead. That path is only exercised from 0b.
  5. Print the password to stdout only. `gate.sh` keeps it in a shell variable and passes it as `E2E_ADMIN_PASSWORD`, to the visual-regression container (`-e`), and as `K6_ADMIN_PASSWORD`. It is never written to a file or a log.
  - The compose `k6` service reads `K6_ADMIN_PASSWORD` instead of `APP_ADMIN_INITIAL_PASSWORD`. `e2e/setup/auth.setup.ts` and `perf/smoke.js` stay unchanged.
  - This is an app-local change to a pack gate file that weakens no check. Raise it as a pack improvement: a pluggable admin-credential step.
- **Mailpit service** (`axllent/mailpit`, pinned release tag, not `latest`) in the default and `full` profiles. SMTP 1025 is on the compose network. The UI and API are published on `127.0.0.1:${MAILPIT_PORT:-8025}`; the gate's `compose()` sets its own port so it never collides with a running dev stack. Update the app's `CLAUDE.md` and README dev step to `docker compose up -d db mailpit`.
  - **Retention (L-32, data-model.md "Retention and deletion"):** the service's `environment` sets `MP_MAX_AGE: 30d` and `MP_MAX_MESSAGES: 500`, and no `MP_DATABASE` (temporary store, deleted when Mailpit exits). Option names and formats verified on https://mailpit.axllent.org/docs/configuration/runtime-options/ (accessed 2026-12-21). ⚠️ When pinning the tag, confirm that release supports `MP_MAX_AGE` (check its changelog). A compose-config test (or the G9 config review) asserts both variables are present.
  - If one gate or E2E stack produces more than 500 emails, the gate's compose override raises `MP_MAX_MESSAGES` for that stack only.
- **Gate rate limits.** The API per-IP sign-in limit is configurable (`APP_LOGIN_IP_LIMIT`, default 30 per 15 min). The gate stack raises it, like the template already raises the nginx `LOGIN_RATE_LIMIT`, because a whole E2E or k6 run signs in from one IP. API tests assert the default numbers exactly (NFR-12).
- **Password blocklist size check (OI-6): done at P7, fails NFR-10.**
  - The template's `security/common-passwords.txt` holds about **1,272 entries**: 1,275 non-empty lines minus 3 comment lines, counted 2026-12-21. It is the NCSC 100k list filtered to ≥ 12 characters. NFR-10 and ASSUMPTION-23 need ≥ 10,000.
  - Replace it, with this order of preference:
    1. A permissively licensed, breach-derived list (SecLists, MIT, is the template's source) filtered at build time to **15–64 characters**, lower-cased and de-duplicated, holding ≥ 10,000 entries. Every entry is then reachable under the 15-character minimum.
    2. If no such source yields 10,000 at that length, the **unfiltered** NCSC 100k list. This meets the count; record the effective count of entries with 15 or more characters for the G9 review.
  - The file header records the source URL, licence, fetch date, filter and count.
  - `PasswordPolicyTest` asserts the loaded size is ≥ 10,000 and that "password1234567" is rejected (AC-03.3). The policy becomes 15–64 (FR-22).
  - Never ship the 1,272-entry list.
- **Security and platform:**
  - `AccountSessionFilter`: epoch, 12 h absolute limit, role reload (ADR-004).
  - `AbuseLimiter` (ADR-007).
  - Jackson `fail-on-unknown-properties` (T-3).
  - Hikari `connection-init-sql` with `lock_timeout=3s` and `statement_timeout=10s`.
  - `SearchIndexingHeaderFilter` plus the nginx `X-Robots-Tag` (NFR-29). The tagged AC-09.7 test comes in 1a.
  - ESLint bans on `innerHTML`, `bypassSecurityTrust*` and `toLocale*String` without `timeZone` (T-5, ADR-003).
  - `app.problems.base-uri`.
  - Spring Modulith `verify()`, plus ArchUnit layer rules.
- **Shared kernel and modules created:** `common` (errors, paging, ETags, `BaseEntity`, `JobRunRecorder`), `config` (`Clock`, `MutableClock` test bean, `app.jobs.enabled`), `studio` (`GET /studio`), `accounts`, `auth`, `staff`, `notifications` (outbox, `email-sender` job every 15 s, SET_PASSWORD template, `EmailTemplateTest` with hostile input).
- **Frontend foundation:**
  - Public shell (G1: header, footer with studio contact from `GET /studio`) and back-office shell (G2: toolbar, side navigation, handset drawer).
  - The chosen direction's tokens and self-hosted fonts. ⚠️ Confirm the OFL licences when the files are added (ux report).
  - `StudioDatePipe` (needed for AC-02.3's retry time).
  - Error interceptor mapping problem slugs to messages; guards.
  - Staff land on `/office` until SCR-11 exists in 1b.
- **Test harnesses:**
  - Authz-negative test generator: one test per `x-roles` exclusion and `x-ownership` rule per in-scope operation (NFR-13).
  - `AuditTrailIT` (accounts).
  - `LogPiiTest` (captures logs, greps fixture emails and names).
  - `e2e/support/mailpit.ts`: reads the newest mail to an address and extracts the link.
- **Checks the architecture left for slice 0 (record the answers in the 0a report):**
  - NFR-16: whether Docker console logs can outlive 30 days with the `local` driver. If they can, turn console logging off in the `full` profile.
  - Whether a separate migration database role is worth it for the pilot (architecture §12 ⚠️).

**Endpoints (10):** `getCsrfToken`, `login`, `logout`, `getCurrentUser`, `checkLink`, `setPasswordWithLink` (SET_PASSWORD), `getStudio`, `listStaffAccounts`, `inviteStaff`, `getStaffAccount`.
**Migrations:** `V202612200900__enable_pg_trgm.sql` (template, unchanged), `V…__create_accounts.sql`, `V…__create_account_tokens.sql`, `V…__create_email_outbox.sql` (the CHECK lists all 10 templates now, so no later constraint change is needed), `V…__create_job_runs.sql` (seeds the 3 job rows), `R__accounts_guards.sql`. Local-only seed `db/seed-local/`: staff Olu Adeyemi and Mira Chen, with a dev-only password documented in the README and stored only as a bcrypt hash; never loaded by the gate or `full` profile.
**Screens:** shells G1/G2, SCR-04 (staff sign-in), SCR-07 (set password, staff header variant), SCR-15 (list, invite dialog, empty state of AC-03.7), SCR-17 (403, 404, error, signed out).
**Emails:** SET_PASSWORD.
**Tests and boundaries:**
- `AbuseLimiterTest`: the 5th failure inside 15 min locks; at +15 min −1 s still locked, at +15 min open; unknown emails behave the same.
- AC-01.3: 72 h + 1 min, plus a ±1 s pair around `expires_at`. ⚠️ The links are implemented as valid while `now < expires_at`; the ACs only fix ±1 min, so the product-owner may object at A2.
- AC-01.4: restart after expiry → new link, still one admin.
- `AccountSessionFilterIT`: 12 h −1 s / +1 s; role re-read per request.
- `TokenSingleUseConcurrencyIT`: two parallel `password-sets` with one token → exactly one 204, the other 422 `link-used`.
- `EmailOutboxRetryIT`: NFR-08, with a failing SMTP stub and 6 retries; the business change is never rolled back.
- `ClientIpForgeryIT`.
**Exploratory charter:** "Explore sign-in, lockout and the set-password link with hostile input (forged XFF, replayed and superseded tokens, a token pasted into a query string, a customer email as `APP_ADMIN_EMAIL`), to discover enumeration, lock bypass or privilege escalation."

### 0b: password reset, deactivation, role change (≈ 0.57 session)
**Stories:** US-06, US-04, US-05 (Should).
**ACs:** AC-06.1..06.6, AC-04.2, 04.4, 04.5, AC-05.1..05.3 (12). AC-04.1 and AC-04.3 are carried to 1a.
**Endpoints (3):** `requestPasswordReset`, `deactivateStaff`, `changeStaffRole` (If-Match). `setPasswordWithLink` gains RESET_PASSWORD (ends all sessions).
**Migrations:** none. **Screens:** SCR-06, SCR-07 (reset mode), SCR-15 (deactivate and role actions, confirmations, 412 handling). **Emails:** RESET_PASSWORD.
**Notes:**
- The `staff` → `classes` dependency (FR-78, ADR-004) is met by creating the `classes` module root with `TeachingSchedule.countUpcomingScheduled(staffId)`. Its 0b implementation returns 0, which is true while the classes table doesn't exist; 1a replaces it with the real query. This is why AC-04.3 is carried.
- **Expired staff invitation (OI-4, non-blocking): "deactivate and re-invite", no new story.**
  - Deactivating an Invited account nulls its email (FR-77, `ck_accounts_email_presence`), so the same address can be invited again (FR-76).
  - Deactivation also marks the account's open tokens superseded, and `password-sets` refuses SET_PASSWORD unless the account is still Invited. An old invite link can therefore never activate a deactivated account.
  - Tests (untagged, traced to FR-77 and FR-76): `InvitedDeactivateAndReinviteIT` and `DeactivatedInviteLinkRefusedIT`.
  - SCR-15 shows no "Send a new link" action (UX OI-10, conflict C-3). For Invited rows the help text reads, in effect, "If the invitation has expired, deactivate this account and invite again." Exact copy comes from the ux-designer.
- The first admin's expiry is covered by AC-01.4 (restart), as before.
**Tests and boundaries:**
- AC-06.3/06.4: 59 and 61 min, plus ±1 s at 60 min.
- AC-06.5: used link.
- `LastAdminConcurrencyIT`: two Active admins demote or deactivate each other at the same moment → exactly one succeeds and one Active admin remains (RULE-20; all Active admin rows locked).
- AC-05.1: role applies on the next request.

**Slice 0 review:** the product-owner accepts US-01, 02 (partially: AC-02.1 and AC-02.5 come at 1b), 03, 05 and 06. US-04 is accepted at the slice 1 review.

## 5. Slice 1: walking skeleton (milestone M3)
**Goal:** A teacher creates a class in the back office, and visitors see it on the public schedule and details page with seats left, studio times (EST/EDT) and "If you book now, you can cancel online until …". The back office lists, edits, copies and deletes classes, and the legal pages exist.
**Dependencies:** slice 0. Q-UX-3/4 and OI-7 answered (before 1b).

### 1a: create, schedule, details (≈ 0.95 session)
**Stories:** US-08, US-09, US-10.
**ACs:** AC-08.1..08.8, AC-09.1, 09.3..09.7, AC-10.1..10.3, plus the carried AC-04.1 and AC-04.3 (19). AC-09.2 is carried to 3a.
**Endpoints (4):** `createClass`, `listTeachers`, `listSchedule`, `getClassDetails`.
**Migrations:** `V…__create_classes.sql` (counters, `has_history`, `waitlist_closed_at`, `identity_retained_until` included, zero or null until later slices).
**Screens:**
- SCR-12 (create).
- SCR-01 (schedule, empty state, "Full" from `availability`, Cancelled display from `status`).
- SCR-02 (information state for everyone; no booking action yet, because customers can't exist before 2a).
- Demo notice bar (FR-07, AC-09.6).
**Backend:**
- `classes` module with `ClassCatalogue` and the real `TeachingSchedule`.
- `ClassLocks` and the `ClassSeatHooks` port with its `@ConditionalOnMissingBean` no-op.
- `common.time.StudioTime` with `resolveClassStart`, `cancelBy`, `promotionCutoff`, `identityRetainedUntil` and `recentClassesFrom`.
- SSR-ready coding rules from here on (stack-decision §5).
**Tests and boundaries:**
- `StudioTimeTest` starts here: DST gap and overlap for AC-08.7/08.8, cancel-by including the DST row of AC-20.5 (Sun 14 Mar 10:00 EDT → Sat 13 Mar 9:00 EST), and the +24 months identity date.
- AC-08.2: start = now is refused, now + 5 min is accepted.
- AC-09.3/09.4: 18:29:59 listed, 18:30:00 not listed.
- AC-09.7: `X-Robots-Tag: noindex` on schedule, details, legal page, API, static file and unknown route. The unknown route is a soft 404 (OI-7).
- AC-09.1: counter fixture.
- AC-04.3: Mira teaches "Pinch pots" → 422 with `upcomingClassCount` 1.
- AC-04.1: a past class still shows the teacher's name (`MutableClock` moved past the start).
- k6: the `perf/` scenario for schedule and details reads is added, and `perf/seed.sql` holds classes.

### 1a-fix: change proposal 1 on what is already built (≈ 0.5 session, plus ≈ 0.1 for its review pass)
A short branch of its own between 1a and 1b, started only after CR-1, A1 and A2 are recorded. It is not a new increment: `increment` stays `1a`, so the gate scope is that of 1a, and it goes through the same review loop. No migration.

**The contract edit and the D1 code merge in the same PR.** `ContractConformanceIT` compares every property, so the contract on `main` without its code would probably fail G5.

| Item (change-proposal-1.md) | Code | Tests |
|---|---|---|
| D1 price and cut-off time on schedule rows | `ClassSummary` gains `priceUsd` and `promotionCutoff` (`ScheduleRow`, `ClassRepository.upcoming`, `ClassViews.summary`); client regenerated; SCR-01 shows the price. The waitlist line follows in 3a | `ClassScheduleIT` (price set, price absent, cut-off value; still 3 statements); `ContractConformanceIT`; schedule page specs (price, no price, Cancelled); visual baselines and axe states |
| D2 a password set through a link ends the sign-in lock (CR-1, FR-17, ADR-007) | `PasswordLinks.setPassword` publishes `PasswordSetByLink`, and `auth` hears it after commit (`@TransactionalEventListener`), so a rolled-back change lifts nothing. The event's `toString` holds no address (NFR-16). `AbuseLimiter` gets a method that clears failures and block but keeps checks in progress. SCR-04: the lock message offers the reset, and the form and submit stay enabled during a lock (the page's own lock and its timer go) | With staff accounts, not tagged AC-06.7 (that comes in 2a). `AbuseLimiterTest`: clears both, keeps checks in progress, five new failures lock again. `PasswordResetIT`: sign-in works at once after the reset; a refused reset or a request for a link lifts nothing; another address stays locked; the per-IP count stays; a staff set-password link lifts the lock too; a wrong attempt that was being checked while the password was set doesn't count afterwards. Sign-in page spec: submit stays enabled, a second refusal shows the current unlock time. E2E: lock in tab A, reset in tab B, sign in from tab A |
| D3 dotted, ASCII-only domains for staff (CR-1) | One shared constraint in `common/validation` with code `email` and the contract's `NewEmail` pattern, used by `InviteStaffRequest`; the same check in the invite dialog. `FirstAdminInvitation` logs an error without the address and invites nobody | Unit table: `x@b`, `x@localhost`, `x@example.`, `x@.com`, `ana@bücher.example` and `aña@example.com` refused; `x@example.com`, `x@mail.example.co.uk`, `ana+1@example.com` and `ana@xn--bcher-kva.example` accepted. `StaffAccountControllerTest`, `FirstAdminInvitationIT`, dialog spec; sign-in with an existing undotted address still works |
| D4 sign-in while signed in | None: works as built | Remove the `NOT_REFUSED` exception from `AuthorizationNegativeIT`; a second sign-in gives a new session for the new person |
| K2 503 `busy` on writes that wait for a locked row | One handler in `ApiExceptionHandler` for `PessimisticLockingFailureException`: `login`, `setPasswordWithLink`, `createClass`, `inviteStaff`, `changeStaffRole`, `deactivateStaff`. No rerun (ADR-001 §3) | `AccountLockingIT` and the same for `createClass`: 503, `busy`, `Retry-After`; a sign-in that ends in 503 counts as no failure. ⚠️ Confirms that a PostgreSQL lock timeout arrives as that type |
| K11 page numbers that are too large | The check in `ClassController` moves to a shared place and also covers `listStaffAccounts`. Later paged lists use it when they are built (1b, 2c, 3c) | The staff-list test comes first ⚠️ |
| AC-08.7 apostrophe | "doesn’t" in the server message (`StudioTime`) | The message's tests; its exception in `ServerCopyTest` is removed |
| AC-04.3 full name | The server message (`TeachesUpcomingClassesException`) still uses the first name; the dialog already uses the full name | `StaffAccountServiceTest`, `ClassScheduleIT` |

### 1b: class list, edit, legal pages, copy, delete (≈ 1.0 session)
**Stories:** US-11, US-12, US-07, US-13 (Should), US-14 (Should).
**ACs:** AC-11.1..11.4, AC-12.2..12.5, AC-07.1, 07.2, AC-13.1..13.3, AC-14.1, 14.3, plus the carried AC-02.1 and AC-02.5 (17). AC-12.1 is carried to 2b and AC-14.2 to 3b.
**Endpoints (4):** `listStaffClasses` (UPCOMING, RECENT), `getStaffClass` (also serves copy, FR-64 UI-only), `updateClass` (If-Match), `deleteClass`.
- `updateClass` accepts capacity with the FR-62 check from now on. It has no promotion side effect until 3b (the hook is a no-op), and the AC-30 tests land in 3b.
**Migrations:** none.
**Screens:**
- SCR-11: two tabs if OI-7 is accepted.
- SCR-12: edit and copy (`?copyOf=:id`), time fields locked when counts > 0.
- SCR-10: three legal pages with the draft-review note. The first draft comes from `core/templates/legal/` (privacy-policy, terms-of-sale adapted to "terms of booking", accessibility-statement); the full content is US-40 in 2a.
- If Q-UX-3/4 are accepted, `/booking-rules` and `/visit` are built with the SCR-10 layout. They are UI-only, have no story and need no endpoint.
- The staff landing moves to `/office/classes`.
**Tests and boundaries:**
- AC-11.2: started 31 days ago is hidden; ±1 s at exactly 30 calendar days (`recentClassesFrom`).
- AC-12.4: edit refused at start and after; allowed at start −1 s.
- AC-12.3 and AC-11.1: counter fixtures.
- `ClassEditETagIT`: two concurrent edits → one 200, one 412.
- AC-14.1: with `has_history = false`.
**Change proposal 1:**
- K7: the refusal to deactivate a teacher links to `/office/classes` ("See classes"). Tests: dialog spec; the AC-04.3 E2E follows the link.
- K11: `listStaffClasses` uses the shared page check of 1a-fix, with a test (400 for a page that is too large).

**Demo D1 (M3), after 1b:** a staff member signs in, creates "Wheel throwing basics" (Tue 12 Jan 2027 18:30), and opens the public schedule and details page in the chosen direction. Show the DST refusal (14 Mar 2:30 AM), the cancel-by line, the class list, edit and copy, and the legal pages. Evidence: gate report and screenshots (desktop and mobile). Owner feedback goes to the backlog, not into slice 1.

## 6. Slice 2: booking and cancellation
**Goal:** a visitor signs up, chooses a password through the emailed link, signs in back to the class, and books a seat that can never be overbooked. They see the booking with its cancel-by time and can cancel up to 24 hours before. Staff see the roster and cancel for a customer who phones.
**Dependencies:** slice 1. UX conflict C-1 (token in the fragment) settled. OI-5 settled by CR-2.

### 2a: legal content, sign-up, confirmation, customer sign-in (≈ 0.87 session)
This section describes the finished increment, 2a-fix (below) included.
**Stories:** US-40, US-15, US-16, US-17.
**ACs:** AC-40.1..40.4, AC-15.1..15.5, AC-16.1..16.4, AC-17.1..17.3, plus AC-06.7 (17). CR-2 adds AC-15.6, AC-16.5, AC-16.6 and the carried AC-01.5 and AC-03.8 in 2a-fix (22).
**Endpoints (2 after CR-2):** `signUp`, `resendEmailConfirmation`. `confirmEmail` was built here for sign-up and moves to 4b. `login`, `checkLink` and `setPasswordWithLink` (gains CONFIRM_EMAIL) are reused.
**Migrations:** `V…__unconfirmed_accounts_have_no_password.sql` (2a-fix, X-db-destructive).
**Screens:**
- SCR-03 sign-up, with the privacy and terms links before submit.
- SCR-07 for sign-up links at `/set-password#token=…` (C-1), with "Send a new link".
- SCR-04 customer mode with the return path (`?return=`, relative in-app paths only) and the "Just signed up?" line.
- SCR-02 visitor call to action "Sign in to book".
- SCR-10 full content (US-40), drafted with legal-compliance-expertise from `docs/legal/obligations.md`. It is marked as a draft awaiting legal review and is not legal advice.
**Emails:** CONFIRM_EMAIL.
**OI-5 resolved here:** sign-up starts no session (FR-09, CR-2). After choosing a password, SCR-07 offers "Sign in" and keeps the class return path, so NFR-20's 5-minute journey holds. There is no automatic sign-in (change-proposal-2.md §9).
**Tests and boundaries:**
- AC-16.1/16.2: 23:59 and 24:01, plus ±1 s at 24 h (at exactly 24 h the link has expired, RULE-19).
- AC-16.3: superseded link.
- `ConfirmTokenSingleUseConcurrencyIT`.
- Open-redirect test for `return` (absolute and protocol-relative URLs are rejected).
- NFR-12, confirmation emails, sign-ups included (AC-15.6): the sixth for one address at 59:59 after the first stores and sends nothing; at 60:00 it is sent. The same pair for the count that the "+" variants share, across sign-up, repeat, resend and reset request.
  - `ana+1@` to `ana+5@` used up: a sign-up with `ana@` still stores and sends. The other way round too.
  - A confirmed address over the limit still answers 409 and takes no place. A sign-up that fails, or runs again after losing the unique index, leaves the count as if it had run once.
  - In parallel: 4 places used, then 8 sign-ups at once for the same unconfirmed address → exactly 1 more email, one account, one usable link, 201 for all.
- AC-15.4: case-insensitive duplicate of an Active customer and of staff.
**Change proposal 1:**
- D2: the code is in place since 1a-fix. The tests are repeated with a customer and tagged AC-06.7 (`PasswordResetIT` and the E2E run from lock to sign-in), together with OI-B13.
- D3: `signUp` uses the address constraint of 1a-fix.
- K2: 503 `busy` also on `signUp` and `resendEmailConfirmation` (`confirmEmail` in 4b).

### 2a-fix: change proposal 2, in the same pull request as 2a (≈ 0.7 session, plus ≈ 0.1 for its review pass)
**Choice: 2a is not merged on its own.** 2a-fix is built on the 2a branch, and both reach `main` in one pull request. `increment` stays `2a`.

| | Merge 2a, then 2a-fix (as first proposed) | One pull request (chosen) |
|---|---|---|
| Work thrown away | R1, design 3 and design 5 would be fixed, tested and reviewed on the confirm page and banner that 2a-fix removes; their missing screens would be captured, and visual baselines and a screen reader run made, for pages that go | None of that |
| Full gate, review and merge rounds | Two | One, on the final code |
| Scope file | Once the approved documents are merged, 2a's gate would ask for AC-01.5, AC-03.8, AC-15.6, AC-16.5 and AC-16.6, which only 2a-fix builds. So 2a would have to be merged before the documents | No such order: documents, contract and code arrive together |
| `main` | Holds the sign-up with the security gap for a while | Never holds it |
| Against | — | A larger pull request, and 2a waits for the owner's approvals |

**Order**
1. The independent review findings are fixed on the 2a branch at once (most are done, see the table). They need no approval.
2. CR-2, A1, A2 and X-db-destructive are recorded. Before that, no code of 2a-fix is written.
3. This document change and the regenerated client go into the 2a branch, then the code and tests of change-proposal-2.md §2 (D1), §6 (D5) and §10, and the findings marked "changes with 2a-fix".
4. **Review loop, no step skipped:** the full 2a gate, whose first run regenerates `docs/spec/traceability.md` (the copy on this branch is the old one; it is never edited by hand); code, security and design review of the 2a-fix difference *and* of what it touches in 2a (sign-up, set password, sign-in, password reset, staff invitation, first admin, limits), against every open finding; the exploratory check of sign-up and the emailed link is run again on the new flow; fixes by another agent; re-review until clean. The first reviews cover only the code that stays unchanged.
   - **Condition of the design review: pictures of every new state, at 1280 and 390 px wide.** The owner approved these pages from text, and the pictures of 2a show the old flow. Without the full set the review doesn't pass and nothing is merged:
     - SCR-03: the form without a password; "Check your email", also after "Send it again".
     - SCR-04: with the "Just signed up?" line; after a refused sign-in.
     - SCR-06: with the "Just signed up?" line; the confirmation.
     - SCR-07, sign-up link: the form with the address and the 18+ and terms line; field errors; "Your account is ready."; expired, before and after "Send a new link"; replaced; used; not valid.
     - SCR-07, reset link and staff link: the form with the address and without that line.
   - The owner sees these pictures at the slice review.
5. The product owner accepts US-15, US-16, US-17 and US-40, with the carried AC-01.5 and AC-03.8; one merge; then 2b starts.

**If the owner refuses D1 or the approvals take long:** 2a can still be merged alone under the approvals in force, before the document change is merged. Then R1, design 3 and design 5 are fixed as well, and 2b waits for the answer.

**Added after the spec critic (ADR-004 points 8 and 9):**
- `AddressClaims` in `accounts`: the one place that judges the holder of an address, and locks it only if it is Unconfirmed (corrected after the design critic). The lock-order comment in `AccountRepository` changes with it. Sign-up, `inviteStaff` and `FirstAdminInvitation` use it now, email change in 4b. A command that loses the unique index runs once more, then answers 503 `busy`.
- The set-password page for sign-up links shows the 18+ line with the terms and privacy links; `adult_confirmed_at` takes the time of the password.
- Tests: AC-03.8 and AC-01.5 (the old link then answers INVALID, no unsent email to it is left, no customer row stays); an Active customer still gives 409, and as first admin an error without the address. `AddressClaimConcurrencyIT`: invitation against use of the link, against a first and against a repeated sign-up, and two invitations, each order forced with a held lock and then unordered × 15: exactly one holder of the address, never a 500, never an Active customer removed. AC-16.1: the line and links in the page spec and E2E, not shown for reset and staff links, the stored time in `EmailConfirmationIT`.

**Added after the design critic (ADR-004 points 3 and 9, ADR-007):**
- The port `ConfirmationEmailLimit` in `accounts`, implemented in `auth` with two counts and a release on rollback. Tests: under "Tests and boundaries" of 2a, above; `ApplicationModules.verify()` stays green.
- `AddressClaimConcurrencyIT`: two admins invite each other's address at the same moment, forced and unordered × 15 → 409 for both, never 503. A sign-up for an Active address answers 409 at once while that account's row is locked by another transaction.
- `LinkCheckResponse.email` and the read-only address on SCR-07. Tests: present for a valid sign-up, reset and staff link; absent for expired, used, replaced and unknown ones, also for an account that exists; not in the log (`LogPiiIT`); page spec for the field's label and `autocomplete="username"`.
- SCR-06: the "Just signed up?" line, the same for every address.

**Findings of the 2a review** (`.factory/reports/review-2a-code-security.md`: R1 to R9; `review-2a-design.md`: 1 to 9; no exploratory report existed on 2026-12-23, its findings are sorted the same way). "Fixed" means on the 2a branch, commits 0f2dfce to 396ef28; the re-review of step 4 confirms it.

| Finding | Class | What to do |
|---|---|---|
| R1 expired session reported as "already confirmed" | falls away with 2a-fix | The banner and the resend by session go |
| R2 back-office data stays on screen after the person changes | independent: fixed | |
| R3 signing up while signed in from another tab gives a refusal page | independent: fixed | |
| R4 class path kept in the browser longer than the privacy notice says | independent: fixed | The entry goes on sign-out and, once expired, at app start. 2a-fix only moves its reader from the confirm page to SCR-07 |
| R5 privacy table lacks rate-limit counters and sessions | independent: fixed | 2a-fix checks the row against the new counts per address and per mailbox |
| R6a one mailbox flooded through `+` addresses | changes with 2a-fix | The shared count of NFR-12 for "+" variants |
| R6b IPv6 client moves within its /64 | independent: fixed | ADR-007 records the rule |
| R7 the page confirms without a click | falls away with 2a-fix | Sign-up links open a form; SCR-05 gets a button in 4b |
| R8 an address accepted at sign-up is refused at sign-in | independent: fixed | |
| R9 no security events are logged | independent: fixed | 2a-fix logs its own events the same way: password set by a sign-up link, sign-up over the limit, unconfirmed account removed; no address in the log (NFR-16) |
| Design 1 "Check your email" doesn't say what to do | changes with 2a-fix | SCR-03 has the new text and no filled button |
| Design 2 screens nobody has seen | independent: fix now | Terms, accessibility, booking rules, privacy at 390, address in use, sign-in errors and lock |
| Design 2, the link and sign-up part | changes with 2a-fix | Capture the states listed in step 4 (SCR-03, SCR-04, SCR-06, SCR-07) instead of the confirm page |
| Design 3 order of the buttons on "Confirmed" | falls away with 2a-fix | SCR-07 has one button, "Sign in", back to the class |
| Design 4 sign-up intro until booking opens | changes with 2a-fix | "Online booking isn't open yet. Create a free account now and you'll be ready when it opens. We'll email you a link to choose your password." 2b restores the approved text (OI-G2) |
| Design 5 banner text | falls away with 2a-fix | |
| Design 6 account menu looks like a library default | independent: fixed | |
| Design 7 privacy page details | independent: fixed | |
| Design 8 reason for the age box | independent: fixed | In SCR-03 |
| Design 9 alignment to the page grid | independent: fixed | The header; the banner part falls away |
| Reviewer's untested cases: customer with `?return=/office/…`, encoded return paths | independent: fix now | |
| Reviewer's untested cases: sign-up against a staff invitation, use against resend of a link | changes with 2a-fix | `AddressClaimConcurrencyIT`; resend and `password-sets` raced |

### 2b: book a seat, last seat to exactly one (≈ 0.90 session) **HR** (threat T-1, NFR-03, NFR-05)
**Stories:** US-18, US-19.
**ACs:** AC-18.1..18.9, AC-19.1, plus the carried AC-12.1 (11). AC-19.2 and AC-19.3 are carried to 3a.
**Endpoints (2):** `createMyBooking`, `getMyClassState`.
**Migrations:** `V…__create_bookings.sql` (without `promoted_from_entry_id`), `R__booking_invariants.sql` v1 (booking guard and counter triggers).
**Screens:** SCR-02 booking states: book; the FR-32 warning before confirming; "Seat confirmed"; already booked; just filled up; started; cancelled; 503 busy retry; button disabled while pending.
**Emails:** BOOKING_CONFIRMED (sender name, subject and footer per FR-94, AC-18.9).
**Backend:**
- `booking` module (implements `ClassSeatHooks`; the no-op steps aside).
- `ClassLocks.lockForSeatChange`; `TransactionRetry` (40P01, 55P03, 40001 → 503 `busy`).
- ArchUnit rule: only `booking` and `classes` use the class lock (in place since 1a).
- The conditional activity UPDATE on `accounts` (FR-30, FR-96) runs **before** the booking INSERT; 0 rows refuses without inserting (architecture §5, ADR-001 §2).
- `ClassLocks.lockForSeatChange` returns the `ClassSeatSnapshot` from a `FOR UPDATE` projection query, and seat decisions use snapshot − `SeatLedger`, never the managed entity's counters (ADR-001 §7). `SeatLedgerTest` starts here.
- Counter fixtures from slice 1 are replaced by real bookings (§2).
**Tests and boundaries:**
- **`LastSeatConcurrencyIT` × 50 (NFR-03, AC-19.1).**
- Double submit within 2 s → one booking, 409 with `existingId`, rendered as booked (AC-18.7, NFR-05).
- AC-18.3 (CR-2): E2E from "Sign in to book" with an unfinished sign-up: sign-in refused, the line and the way to a new link shown, no booking row.
- AC-18.5: booking at start −1 s accepted, at start refused.
- AC-18.4: the `cancellableOnlineIfBookedNow` flip at cancel-by ±1 s.
- `waitlistOpen` in the 409 `class-full` answer flips at the cut-off ±1 s (API part of AC-19.2/19.3).
- `ClassEditVsBookingConcurrencyIT`: a start or duration edit racing a booking → either the booking stands and the edit gets 422 `time-locked`, or the edit stands and the booking's `cancel_by` matches the new start.
- `DeleteVsBookingConcurrencyIT`: either 204 and the booking gets 404, or the booking stands and the delete gets 422 `class-has-history`.
- One direct-SQL test per v1 trigger and constraint (`ck_classes_confirmed_within_capacity`, `trg_bookings_guard`, `trg_bookings_counts`).
- AC-12.1 re-run with 5 real customers: no outbox rows.
**Early warning, not part of the DoD:** a G8 k6 dry run with the booking write scenario, to see write p95 under contention (ADR-001 ⚠️ estimate).
**Exploratory charter:** "Explore booking the last seat with two browsers, double clicks, a throttled network and a second tab, to discover overbooking, duplicate emails or confusing states."

### 2c: My bookings, cancel, roster, staff cancel (≈ 0.88 session) **HR** (threat I-1, deadlines R5)
**Stories:** US-20, US-21, US-22, US-23.
**ACs:** AC-20.3..20.5, AC-21.1..21.5, AC-22.1..22.4, AC-23.1..23.3 (15). CR-3 adds the carried AC-18.10 in 2c-fix (16). AC-20.1 is carried to 3a and AC-20.2 to 3c.
**Endpoints (5):** `listMyBookingItems` (UPCOMING, PAST; bookings only until 3a), `getMyBooking`, `cancelMyBooking`, `getRoster`, `cancelBookingForCustomer`.
**Migrations:** none.
**Screens:** SCR-08 (bookings; empty state), SCR-13 (bookings section, staff cancel with confirmation), SCR-17 "Not found" for other people's ids.
**Emails:** BOOKING_CANCELLED, sent to the customer only, never to staff (FR-52).
**Tests and boundaries:**
- AC-21.1..21.3: 09:59, 10:00:00 allowed, 10:00:01 refused with `studioPhone`.
- AC-20.5: DST cancel-by shown as EST.
- AC-23.2: staff cancel at start −1 s allowed, at start refused.
- Idempotent repeat cancel → 200 unchanged (NFR-05).
- `CustomerVsStaffCancelConcurrencyIT`: both at once → one terminal status, one email.
- BOLA: AC-20.4 and AC-21.4 give 404, never 403, with no detail.
- AC-22.4: no list or export endpoint exists (contract check).
- AC-14.2 can now be set up with a real cancelled booking; its test still lands in 3b.
**Change proposal 1:** K11: `listMyBookingItems` uses the shared page check of 1a-fix, with a test.
**Change proposal 2:** D2 moves to 3c (change proposal 3). Its API part is built.
**Change proposal 3:** 2c was finished before its approval, so it is done and merged without the account check and without contract 0.4.0. Both come in 2c-fix.
**Exploratory charter:** "Explore cancelling around the 24-hour line and across the 14 Mar 2027 DST change, and change ids in URLs and bodies, to discover wrong deadlines or other people's data."

### 2c-fix: account check, booking limit, icon font, emails, reopened link page, open points of 3a and 3b (≈ 0.85 session, plus ≈ 0.1 for its review pass)
**Order: after 3b, before 3c**, with its own pull request, once change proposal 3 is approved. 3a was merged while that approval was open, and 3b is merged under the contract then in force (0.3.0). If the approval comes before 3b is merged, 3b is finished first: 2c-fix changes its pages and emails. The approved documents, contract 0.4.0 and the code reach `main` together. Three new ACs, AC-18.10, AC-26.10 and AC-31.5 (CR-3), listed under 2c, 3a and 3b in `slice-scope.yaml`; no new stories, operations or migrations. The gate runs with `increment: 3b`, which includes all three. OI-L8 and OI-L9 need nothing here: both were built and tested in 3b.
- **OI-I4, first (≈ 0.15):** the account check of ADR-009 with contract 0.4.0: the server's filter, and the header on the four operations built so far, `createMyBooking`, `cancelMyBooking`, `joinWaitlist` and `leaveWaitlist`; the class page and My bookings; the check after a lost answer. Later operations bring it with them: `closeMyAccount` and `updateMyProfile` in 4a, `requestEmailChange` in 4b. Tests: change-proposal-3.md §2. **The site isn't opened to customers without it (A4 condition, OI-I4).**
- **OI-J1 (≈ 0.15):** the limit of NFR-12 on booking and on joining (CR-3, AC-18.10, AC-26.10) and ADR-007 point 5, with the page's texts (SCR-02) and one sentence in the privacy notice that bookings and waitlist places are counted to prevent misuse. Tests: change-proposal-3.md §3, among them:
  - `BookingLimitConcurrencyIT`.
  - **`WaitlistJoinLimitIT`:** in a full class two customers cancel and rejoin in turn; every cancellation still promotes the other, the 6th join of one of them within 24 hours gets 429 with the right `Retry-After`, and no row or email follows. Also: the 20th and 21st join in an hour, 59:59 and 60:00, entries by staff and bookings don't count, leaving at the limit works, and two parallel joins at 19 → one passes.
  - `MixedOperationsConcurrencyIT` uses enough customers to stay below both limits.
  - **A4 condition: before real email goes out.**
- **OI-H2:** only the icons in use are delivered, instead of the 4.0 MB font. Test: the build fails when an icon in use is missing from the subset. Port to the factory pack.
- **OI-H4:** one layout for every email template: the studio's name in the brand colour, a system-safe serif heading, one button with the link's address visible below it, a readable width, no remote images, the phone number, "If it wasn't you, ignore this email" as its own paragraph. Sentences fixed by an AC stay word for word, the plain-text part too. Eight templates exist by now; 4a and 4b add the last two in this layout.
- **OI-H6:** the state "No link in the address" of SCR-07. Tests: reload, Back after the password is set, `/set-password` opened by hand (no request is sent), a cut-off token still "isn't valid"; axe and visual baseline.
- **Open points of 3a and 3b (≈ 0.15; change-proposal-3.md §6):**
  - OI-L2, OI-L10: `promotionCutoff` and `waitlistOpen`; `waitlist-closing.ts` goes. Tests: `waitlistOpen` at the cut-off −1 s, 0 s, +1 s and after the job; My bookings with a wrong device clock.
  - OI-L6: SCR-17's sentence. Test: the session ends at each of the four actions; without an action the old text stays.
  - OI-M3: the new sentence in "No seat came free", with the class page as the button. Test: `EmailTemplateTest`, both parts.
  - OI-M4 (D5; CR-3 part B, AC-31.5): `getRoster` of a cancelled class; its page without "Seats" and "Waiting". Tests: only `CANCELLED_BY_STUDIO` rows, not somebody who had cancelled before; a closed account is "Former customer"; customer and visitor refused; a running class unchanged. One phrase in the privacy notice.
  - The words of AC-20.1 ("Waitlist position 2") and AC-27.1 ("You're number 1 on the waitlist") on the pages, and in the tests tagged with them.

**Slice 2 review:** the product-owner accepts US-40, 15, 16, 17, 18, 21, 22, 23, plus the carried AC-12.1 (completing US-12) and AC-06.7 (added to US-06 by CR-1). US-19 and US-20 complete in slice 3.

## 7. Slice 3: waitlist, class changes and attendance (milestone M4)
**Goal:** a full class has a fair waitlist. Freed seats go automatically to the first person waiting until 2 hours before the start, and the waitlist then closes with a message. Staff can raise or lower capacity safely, cancel a class (everyone is told), see the waitlist, mark attendance, and book or waitlist a customer who phones.
**Dependencies:** slice 2.

### 3a: join, promotion, leave (≈ 0.95 session) **HR** (threat T-1, NFR-04, RULE-07/09)
**Order:** merged before 2c-fix, while change proposal 3 waited for approval.
**Stories:** US-26, US-28, US-27.
**ACs:** AC-26.1..26.10 (26.10 added by CR-3, built in 2c-fix), AC-28.1..28.8, AC-27.1..27.3, plus the carried AC-09.2, AC-19.2, AC-19.3 and AC-20.1 (25). AC-28.9 is carried to 3b.
**Endpoints (3):** `joinWaitlist`, `getMyWaitlistEntry`, `leaveWaitlist`. `listMyBookingItems` and `getMyClassState` gain waitlist items, and the cancel endpoints gain `fillFromWaitlist`.
**Migrations:** `V…__create_waitlist_entries.sql` (+ `waitlist_queue_no_seq`), `V…__add_bookings_promoted_from_entry.sql` (additive), `R__booking_invariants.sql` v2 (waitlist triggers plus both "never booked and waiting" triggers).
**Screens:**
- SCR-02: join, "You're number n", leave; seats available → book instead; closed.
- SCR-01: the waitlist entry point (AC-09.2), with "Waitlist open until …" on Full rows from `promotionCutoff` (change proposal 1, D1). Check that the dated line wraps well at 320 px.
- SCR-08: waitlist items and positions; promoted bookings.
- SCR-02 offer after "just filled up" (AC-19.2/19.3).
**Emails:** SEAT_PROMOTED.
**Tests and boundaries:**
- AC-26.4/26.5: 07:59:59 joins, 08:00:00 refused.
- AC-26.9: the DST cut-off at 1:00:00 AM EST.
- AC-28.8: promotion at the cut-off −1 s.
- AC-28.3..28.5: `cancelByForPromotion` at the 24-hour mark ±1 s, and cancel at 16:30:00 / 16:30:01.
- AC-28.6: no promotion after the cut-off.
- AC-28.7: email failing, the promotion stands.
- **`PromotionVsBookingConcurrencyIT`** (AC-28.2): Cara cancels while Dan books → Ana gets the seat.
- A cancellation with 3 waiting promotes exactly 1 (`MultiSeatPromotionIT`, single-seat case; ADR-001 §7).
- **`MixedOperationsConcurrencyIT` v1 × 20 (NFR-04):** book, cancel (customer and staff), join, leave, promotion; ≥ 20 snapshot checks and the end state; seed logged.
- Direct-SQL tests for each v2 trigger.
- Position renumbering after leave (AC-27.1, 27.2).
**Exploratory charter:** "Explore promotion chains (several cancellations, leave and rejoin, the same person booking while waiting) to discover lost seats, wrong order or duplicate holds."

### 3b: cut-off job, capacity, class cancellation (≈ 0.90 session) **HR** (jobs and time, NFR-09)
**Stories:** US-29, US-30, US-31.
**ACs:** AC-29.1..29.4, AC-30.1..30.4, AC-31.1..31.5 (31.5 added by CR-3, built in 2c-fix), plus the carried AC-14.2 and AC-28.9 (15).
**Endpoints (1):** `cancelClass`. `updateClass` gains the capacity-increase promotion through `ClassSeatHooks.afterCapacityIncreased` and the 422 `capacity-below-booked` + `lowestAllowed` answer.
**Migrations:** none planned; `V202612251020__add_email_outbox_skipped_status.sql` was added in the build (its own X-db-destructive approval).
**Jobs:** `waitlist-closure` (60 s fixed rate from boot; first run catches up all overdue classes; ADR-002).
**Screens:**
- SCR-12: capacity error and success.
- SCR-11/SCR-13: "Cancel class" with the counts in the confirmation.
- SCR-01/02: Cancelled display (AC-31.2).
- SCR-08: past item "Waitlist closed, no seat".
- SCR-11: the delete refusal offers "Cancel class" (AC-14.2).
**Emails:** WAITLIST_CLOSED, CLASS_CANCELLED.
**Tests and boundaries:**
- `WaitlistClosureJobIT`: entries Not promoted ≤ 5 min after the cut-off (AC-29.1, AC-28.9, NFR-09); catch-up after downtime.
- AC-29.4: booking at 16:31 while Waiting → the entry is Not promoted with no "no seat" email.
- A cancellation stored exactly at the cut-off vs the job → never promoted.
- `CapacityVsBookingConcurrencyIT`.
- **`MultiSeatPromotionIT`, 2 freed seats with 3 waiting** (design-critic D3.4): capacity 8 → 10 with 8 Confirmed and 3 Waiting, in a command that loads the class entity first → exactly the 2 lowest `queue_no` entries promoted, the third Waiting at position 1, `confirmed_count = 10`, no CHECK violation, no 500.
- Class cancel vs concurrent book or join → the CHECK `ck_classes_cancelled_empty` holds.
- AC-31.3: cancel at start −1 s allowed, at start refused.
- **`MixedOperationsConcurrencyIT` v2 × 20:** the clock moves past the cut-off mid-run while the job runs; capacity changes; class cancellation in 10 of 20 runs (ADR-001).
**Exploratory charter:** "Explore a class through its last 3 hours (capacity changes, cancellations, the cut-off, studio cancellation) to discover promotions after the cut-off or customers left without an email."

### 3c: waitlist on roster, attendance, staff booking (≈ 0.95 session)
**Order:** after 2c-fix. Only while change proposal 3 waits for approval may 3c start before it; it then stops at the next clean commit until 2c-fix is merged.
**Stories:** US-32, US-33, US-24 (Should).
**ACs:** AC-32.1..32.4 (32.4 added by CR-3), AC-33.1..33.8, AC-24.1..24.6, plus the carried AC-20.2 (19).
**Endpoints (5):** `getClassWaitlist`, `markAttendance`, `searchCustomers` (≥ 3 characters, ≤ 10 results, Active only), `bookForCustomer`, `addToWaitlistForCustomer`.
**Migrations:** `V…__create_attendance_marks.sql`.
**Screens:** SCR-13 (waitlist section; attendance after the start; "Nobody was booked"), SCR-14 (book-for-customer dialog), SCR-08 past item with "Attended" (AC-20.2).
**Emails:** BOOKING_CONFIRMED and SEAT_PROMOTED reused for staff bookings (FR-47).
**Tests and boundaries:**
- AC-33.3..33.5: 18:29 refused; 18:30:00 on day 7 allowed; 18:30:01 refused.
- AC-33.8: the 7-calendar-day window across the 14 Mar DST change.
- `AttendanceMarkConcurrencyIT`: two staff marking one booking → one row, last write wins with `updated_by`.
- The search bounds (AC-24.3: "ru" → no query) and the trigram index.
- Staff booking under the same lock (AC-24.4).
- BOLA and role negatives (AC-24.6, 32.3, 33.6).
- `MixedOperationsConcurrencyIT` gains staff booking and staff waitlist operations.
**Change proposal 1:**
- K2: `markAttendance` answers 503 `busy` when the booking row stays locked.
- K11: `getClassWaitlist` uses the shared page check of 1a-fix, with a test.

**Change proposal 2, moved here from 2c by change proposal 3:** D2, the page part: teacher filter and price in the staff class list (SCR-11) and the "See classes" link. Tests: change-proposal-2.md §3.

**Change proposal 3 (OI-M4; CR-3 part B, AC-32.4):** `getClassWaitlist` of a cancelled class returns the places cancelled with it, and SCR-13 shows them. Test: nobody who had left before.

**Milestone M4 checkpoint (after 3c):** a slice review with evidence and screenshots. A full owner demo is optional; D2 follows slice 4.

## 8. Slice 4: account and privacy
**Goal:** customers correct their details, download their data and close their account. Personal data disappears on schedule: anonymised after 24 months; unused accounts warned and then deleted; unconfirmed accounts deleted after 7 days. Customers and staff can change their password, and customers their email.
**Dependencies:** slice 3 (closure reuses cancellation and promotion; US-39 relies on staff booking from 3c).

### 4a: close account, download data, correct details (≈ 0.60 session) **HR** (privacy, erasure, NFR-17)
**Stories:** US-37, US-36, US-25.
**ACs:** AC-37.1..37.5, AC-36.1..36.3, AC-25.1..25.3 (11).
**Endpoints (4):** `closeMyAccount` (password re-entry), `downloadMyData`, `getMyProfile`, `updateMyProfile` (If-Match).
**Migrations:** `V…__create_account_closures.sql`.
**Screens:** SCR-09 (profile, download, close). Before closing, SCR-09 suggests downloading the data first (OI-8 resolved in copy).
**Emails:** ACCOUNT_CLOSED (with no separate per-booking cancellation emails, AC-37.1).
**Backend:**
- `privacy` module: `AccountClosure.close`, with lock order classes (id order) → account, then re-check (ADR-006).
- Anonymisation sets `customer_id = NULL` and nulls the customer's actor ids.
- `AFTER_COMMIT` closure-log append to the `closure-log` volume, plus re-export of unexported rows at start-up.
- Replay mode `APP_REPLAY_CLOSURES=true`.
**Tests and boundaries:**
- AC-37.1: future bookings are cancelled whatever their cancel-by time; Ben is promoted.
- AC-37.3: the same email can sign up again.
- `ClosureVsBookingConcurrencyIT`: closure while staff book the customer → the closure retries with the changed class set. Self-booking case (design-critic D2.1): the customer books a class they hold nothing in while their account closes → either the booking commits and the closure cancels it, or the booking answers 401 `session-ended`; never 500 or FK 23503.
- **`MixedOperationsConcurrencyIT` v3:** account closure added (architecture §10 NFR-04).
- `ClosureLogReplayIT`: restore an older dump, replay, and the closed accounts are gone with no email sent.
- The data export matches the privacy notice's data map (AC-36.1).
**Change proposal 1:** K2: `updateMyProfile` answers 503 `busy` when the account row stays locked.
**Exploratory charter:** "Explore closing accounts that hold bookings, waitlist places and past attendance, then look at rosters, exports and sign-up, to discover leftover personal data."

### 4b: retention daily run, email and password change (≈ 0.78 session)
**Stories:** US-38, US-39, US-34 (Should), US-35 (Should).
**ACs:** AC-38.1..38.3, AC-39.1..39.6, AC-34.1..34.6, AC-35.1..35.3 (18).
**Endpoints (3):** `requestEmailChange`, `changePassword`, `confirmEmail` (CHANGE_EMAIL, with SCR-05 and its button).
**Migrations:** none.
**Jobs:** `daily-run` at 03:00 studio time, with the start-up slot check. It runs all 8 steps of ADR-002: anonymise, clear stale warnings, close, warn, delete unconfirmed, purge the outbox (NFR-28), purge tokens, export and prune the closure log.
**Screens:** SCR-05 (confirm a new email address), SCR-09 (email change, password change), SCR-16 (staff password change). The back-office toolbar "Profile" link appears here.
**Emails:**
- DELETION_WARNING.
- The email-change link uses the CONFIRM_EMAIL template with CHANGE_EMAIL wording. The outbox CHECK has no separate template (data-model.md), so no migration is needed. ⚠️ If the ux-designer wants a distinct email, it is an additive slice-0-style decision to raise before 4b.
**Tests and boundaries (`RetentionDailyRunIT`, `DailyRunCatchUpIT`, `StudioTimeTest` rows):**
- AC-38.1..38.3: Thu 11 Jan 2029 kept; Fri 12 Jan 03:00 kept; Sat 13 Jan removed.
- AC-39.1 and AC-39.6: the 23-month warning counts from when the booking was made.
- AC-39.2: deleted on the 30th day.
- AC-39.4: unconfirmed deleted on day 7, counted from the latest sign-up (`adult_confirmed_at`), ±1 s; a repeated sign-up on day 6 starts the 7 days again.
- AC-39.3 and AC-39.5: activity clears the warning.
- Calendar-month arithmetic across DST days.
- NFR-28: outbox rows deleted 30 days after they finish.
- `InactivityClosureVsSignInIT`: a sign-in racing the closure step → the account survives (re-check under the account lock).
- NFR-09: a missed 03:00 slot runs within 60 s of start-up.
- AC-35.1: other sessions end, the current one continues (epoch re-issue).
- AC-34.2: sign-in with the new email.
**Change proposal 1:**
- D3: `requestEmailChange` uses the address constraint of 1a-fix (CR-1).
- Confirming CHANGE_EMAIL supersedes open RESET_PASSWORD links (ADR-004). Test: a reset link sent to the old address before the change answers 422 `link-superseded` and lifts no lock.
- K2: 503 `busy` also on `changePassword`, `requestEmailChange` and `confirmEmail`.

**Change proposal 2:**
- AC-34.5: setting or changing a password supersedes open CHANGE_EMAIL links (FR-21, FR-25). Test: a change asked for before a reset, and before a password change, answers 422 `link-superseded` afterwards, and the address stays.
- AC-34.6: `requestEmailChange` and `confirmEmail` use `AddressClaims` (ADR-004 point 9). `AddressClaimConcurrencyIT` gains confirming a change against use of the sign-up link, a repeated sign-up, a staff invitation and another customer's change to the same address: one holder, the loser gets 409 and keeps the old address. Two customers asking for each other's address at the same moment both get 409, never 503.
- NFR-12: `requestEmailChange` uses the port `ConfirmationEmailLimit` with counts of its own (ADR-007). Tests: the sixth email to one new address at 59:59 after the first isn't sent, the answer is still 202 and the last link works; at 60:00 it is sent; "+" variants share one count; five change requests for `ana@` don't stop a sign-up with `ana@`; a request refused with 409 takes no place.
- Loading SCR-05 changes nothing; only its button uses the link. Test: a second browser opens the link and does nothing, the address stays.
- When the daily run works, remove "Automatic deletion isn't switched on yet" (two places) from the privacy notice, with its test and date (AC-40.2), and add to the sign-up email that an unused sign-up is deleted after 7 days. Deletion working is a condition for going online (A4).

**Demo D2 (after slice 4, before P11):** the full journey, rehearsing the UAT script (NFR-20):
1. A visitor books within 5 minutes.
2. A late cancellation is refused and the customer is told to phone.
3. A waitlist promotion and its email.
4. A studio cancellation.
5. Attendance.
6. The customer downloads and closes their account.
7. The daily run on a moved clock (shown from an IT report, not live).

Evidence: gate report, traceability matrix (176 of 176 Must ACs), screenshots and Mailpit captures.

**After slice 4 (not slices):**
- G8 with the full 10× data set and k6 scenarios for every write. `perf/seed.sql` is grown in each increment that adds a table.
- G9 security review; G10 release audit; runbook with the security programme and breach procedure (NFR-26).
- Deploy-prep rehearsal: restore drill with closure replay (NFR-07, NFR-17); the A4 checks for nginx `realip` behind Caddy, the `X-Robots-Tag` switch-off asserting absence (architecture §10 ⚠️), and SSR trigger T1.

## 9. Concurrency and time-boundary tests by slice
| Increment | Concurrency (Testcontainers PostgreSQL 18) | Time boundaries (`MutableClock`, ±1 s) |
|---|---|---|
| 0a | `TokenSingleUseConcurrencyIT` | Lockout window and unlock (NFR-12); 72 h link (AC-01.3); 12 h absolute session |
| 0b | `LastAdminConcurrencyIT` (RULE-20) | 60 min reset link (AC-06.3/06.4) |
| 1a | — | DST gap and overlap (AC-08.7/08.8); start ≥ now (AC-08.2); schedule at start (AC-09.3/09.4); cancel-by incl. DST (`StudioTimeTest`) |
| 1b | `ClassEditETagIT` (412) | 30 calendar days (AC-11.2); edit at start (AC-12.4) |
| 2a | `ConfirmTokenSingleUseConcurrencyIT` (through `password-sets`); 8 sign-ups at once with one address → one account, one usable link; a repeated sign-up racing the use of the link; 8 sign-ups at once with one place left → one email; `AddressClaimConcurrencyIT` (staff invitation against sign-up and use of the link; two admins inviting each other) | 24 h sign-up link (AC-16.1/16.2); sixth confirmation email at 59:59 and 60:00, per address and for the shared "+" count (NFR-12, AC-15.6) |
| 2b | **`LastSeatConcurrencyIT` × 50** (NFR-03); double submit (NFR-05); `ClassEditVsBookingConcurrencyIT`; `DeleteVsBookingConcurrencyIT` | Booking at start (AC-18.5); FR-32 flag at cancel-by (AC-18.4); `waitlistOpen` at cut-off |
| 2c | `CustomerVsStaffCancelConcurrencyIT`; idempotent repeat cancel | Cancel-by 10:00:00 / 10:00:01 (AC-21.2/21.3); DST cancel-by display (AC-20.5); staff cancel at start (AC-23.2) |
| 3a | **`PromotionVsBookingConcurrencyIT`** (AC-28.2); **`MixedOperationsConcurrencyIT` v1 × 20** (NFR-04); `MultiSeatPromotionIT` single-seat case (1 freed, 3 waiting → 1 promoted) | Join at cut-off (AC-26.4/26.5); DST cut-off (AC-26.9); promotion at cut-off (AC-28.8); promoted cancel-by at the 24 h mark (AC-28.3..28.5) |
| 3b | `CapacityVsBookingConcurrencyIT`; **`MultiSeatPromotionIT`: 2 freed seats, 3 waiting → exactly 2 promoted** (ADR-001 §7); class cancel vs book/join; cut-off cancel vs job; **Mixed v2 × 20** (clock past cut-off, class cancel) | Job lag ≤ 5 min (AC-29.1, AC-28.9, NFR-09); booking after cut-off while Waiting (AC-29.4); class cancel at start (AC-31.3) |
| 3c | `AttendanceMarkConcurrencyIT`; Mixed + staff operations | Attendance window start and end incl. DST (AC-33.3..33.5, 33.8) |
| 4a | `ClosureVsBookingConcurrencyIT` (staff and self-booking cases); **Mixed v3** (closure) | Future vs past bookings at the closure instant |
| 4b | `InactivityClosureVsSignInIT`; `AddressClaimConcurrencyIT` with email change | 24 months (AC-38.1..38.3); 23 months + 30 days (AC-39.1, 39.2, 39.6); 7 days (AC-39.4); catch-up slot (NFR-09); sixth email-change message at 59:59 and 60:00 (NFR-12) |

## 10. Architecture open issues → where each is resolved
| # (architecture §14) | Resolution | Increment |
|---|---|---|
| OI-1 UX specs vs architecture (routes, copy, states) | Routes follow the UX specs (`/office/*`, `/office/staff`, `/office/profile`, `?return=`); architecture §3.2 said so. Problem `detail` texts take the AC wording. The one real conflict, token in query vs fragment, is C-1 (§11) | A2 review; applied from 0a (routes, SCR-07) and 4b (SCR-05) |
| OI-2 `proxy.inc` appends X-Forwarded-For (pack defect) | App override `X-Forwarded-For $remote_addr` + `ClientIpForgeryIT`; `realip` behind Caddy at A4; orchestrator raises the pack fix | 0a (A4 follow-up in deploy-prep) |
| OI-3 bootstrap admin password env vs invite | `FirstAdminInvitation` + `scripts/lib/bootstrap-admin.mjs` via the Mailpit API feeding `E2E_ADMIN_PASSWORD` / `K6_ADMIN_PASSWORD`; pack improvement raised | 0a |
| OI-4 resend an expired staff invitation | **Deactivate and re-invite, no new story** (deactivation frees the email; old links refused); SCR-15 help text instead of "Send a new link" | 0b |
| OI-5 sign-up does not start a session | Kept; SCR-07 offers "Sign in" with the return path (CR-2) | 2a |
| OI-6 blocklist size unverified | **Checked: about 1,272 entries (< 10,000).** Replaced per §4 0a; size asserted by test | 0a |
| OI-7 soft 404 for unknown SPA routes | Accepted until SSR; AC-09.7 asserts the header on the unknown route | 1a (test); revisit at A4 with SSR |
| OI-8 closure prevents a later download | SCR-09 copy suggests downloading first | 4a |
| **OI-9 (new, blocking for the first gate)** The pack's G5-runtime (`ContractConformanceIT`: "in the contract but not implemented") and G7-trace (`traceability.mjs`: every Must AC in `04-user-stories.md`) assume the whole contract and backlog are delivered, so every slice before the last fails | **Resolved as a factory change** (commit bb8a17c, quality-gates.md §2b), not app-local. The scope is `docs/design/slice-scope.yaml` (approved with A2, immutable after it); the current increment is `increment:` in `.factory/state.yaml`. `slice`/`pr`/`merge` check the cumulative scope (G7-trace: in-scope Must ACs; G5-runtime: tolerates unimplemented operations only outside the scope); `release` and `all` check everything; `G0-scope` fails on a malformed file, an unknown or duplicate id, or a Must AC or operation in no increment | Set `increment=0a` before the 0a gate |
| **OI-10 (new)** `scripts/gate.sh` reads the admin password from `.env.example` | Covered by OI-3's bootstrap; app-local gate change, pack improvement raised | 0a |

## 11. UX conflicts for `docs/design/open-issues.md` (not filed here: write scope)
| # | UX spec says | Architecture says | Proposed resolution |
|---|---|---|---|
| C-1 | SCR-05 `/confirm-email?token=…`, SCR-07 `/set-password?token=…` | Token in the URL **fragment** (`#token=`), never in a query string that reaches server logs or `Referer` (ADR-004, threat S-3) | Fragment, for security. The SPA reads `location.hash` (through the injected `DOCUMENT`) and posts it to `/auth/link-checks`. The page specs' route lines are updated at A2. Behaviour and copy are unchanged |
| C-2 | Routes `/office/...`, `?return=` | §3.2 `/staff/...`, `/admin/staff`, `returnUrl` | UX wins, as §3.2 anticipated. API paths are unchanged (`/api/v1/staff/**`, `/api/v1/admin/**`). **Applied:** architecture §3.2 and §11 now use `/office/*` and `?return=` (A2 fix round 1) |
| C-3 | SCR-15 OI-10 proposes "Send a new link" for expired invitations | No requirement; OI-4 workaround | Not built in this release. SCR-15 gets help text for Invited rows. A Should story only if the product-owner wants it later (contract change: an additive `POST /admin/staff-accounts/{id}/invitation`) |
| C-4 | `/booking-rules` and `/visit` content pages proposed (not in 06-screens) | Not in the FR map | UI-only pages with no endpoint, built in 1b if the owner accepts Q-UX-3/4 at A2; otherwise the content goes to the schedule footer |

## 12. Demo points and reviews
| When | What | Evidence |
|---|---|---|
| End of every increment | Gate, a11y/design audit, independent review, fixes by another agent, re-review; micro-retro | `.factory/reports/` gate and review reports |
| End of every slice | Product-owner slice review (accept or reject with AC references), including carried ACs | Gate report, `traceability.md`, screenshots |
| **D1 after slice 1 (M3)** | Walking skeleton with the owner (§5) | Screenshots desktop and mobile, gate report |
| M4 after slice 3 | Slice review; owner demo optional | Same |
| **D2 after slice 4** | Full journey and UAT rehearsal with the owner (§8) | Gate report, traceability 176/176 Must, Mailpit captures |

Exploratory QA sessions: 0a, 2b, 2c, 3a, 3b, 4a (the increments that carry the four high-rated threats S-1, T-1, I-1, E-1, plus jobs and erasure).

## 13. Completeness checks
- **Stories:** 40 of 40 in exactly one slice (0: 6, 1: 8, 2: 10, 3: 9, 4: 7). All 34 Must stories are assigned; the 6 Shoulds sit in the backlog's slices.
- **ACs:** 200 assigned (0a 15, 0b 12, 1a 19, 1b 17, 2a 22, 2b 11, 2c 16, 3a 25, 3b 15, 3c 19, 4a 11, 4b 18), of which 16 are carried (§2). Must ACs: 176.
- **Endpoints:** 46 of 46 operations assigned (0a 10, 0b 3, 1a 4, 1b 4, 2a 2, 2b 2, 2c 5, 3a 3, 3b 1, 3c 5, 4a 4, 4b 3).
- **Migrations:** every row of the data-model plan is assigned: 0a (template trgm, accounts, account_tokens, email_outbox, job_runs, `R__accounts_guards`), 1a (classes), 2a-fix (unconfirmed accounts have no password), 2b (bookings, `R__booking_invariants` v1), 3a (waitlist_entries, bookings promoted-from, `R__booking_invariants` v2), 3b (outbox status `SKIPPED`), 3c (attendance_marks), 4a (account_closures).
  - ⚠️ data-model.md lists attendance marks under slice 3 without fixing its position; 3c is where US-33 lands.
- **Emails:** 10 of 10 templates (0a SET_PASSWORD; 0b RESET_PASSWORD; 2a CONFIRM_EMAIL; 2b BOOKING_CONFIRMED; 2c BOOKING_CANCELLED; 3a SEAT_PROMOTED; 3b WAITLIST_CLOSED, CLASS_CANCELLED; 4a ACCOUNT_CLOSED; 4b DELETION_WARNING).
- **Jobs:** `email-sender` 0a, `waitlist-closure` 3b, `daily-run` 4b.
- **Screens:** SCR-01..17 all placed. SCR-14 is in 3c, SCR-05 and SCR-16 in 4b.
- **Unassigned:** nothing. The UI-only FRs (FR-06, 07, 08, 19, 32 UI part, 64, 91–93) sit with their stories.

## 14. Machine-readable scope: see `docs/design/slice-scope.yaml`
The gate scope is **`docs/design/slice-scope.yaml`** (factory quality-gates.md §2b). It is the single source of truth for each increment's stories, ACs and operationIds, and it is committed, approved with A2 and immutable after it. It is not copied here, so the two cannot drift. Its content is the one this plan was written against: the 12 increments 0a..4b in delivery order, with the stories, AC lists (including the carried ACs of §2) and operations named in §4–§8, and the counts in §13.

- **Current increment:** `increment:` in `.factory/state.yaml` (`state.mjs set <app> increment=<id>`; `GATE_INCREMENT` overrides it for one run). It is never written into the scope file.
- **Cumulative scope** = every increment from 0a up to and including the current one.
- **Checks:** `G0-scope` fails on a malformed file, an unknown or duplicate id, or a Must AC or operation in no increment. The gate report's first line states the scope.

## 15. Risks and levers
| Risk | Effect | Response |
|---|---|---|
| Scope and plan drift apart (OI-9) | A gate checks the wrong increment, or the plan describes increments the gate doesn't know | `slice-scope.yaml` is the only source and is immutable after A2; this plan points at it (§14) instead of copying it. The file is immutable after A2 (quality-gates.md §2b), so re-cutting increments later is the orchestrator's and owner's call, not the plan's |
| 2b/3a concurrency tests flaky or slow (50 × and 20 × repeats) | Gate time and false failures | Seeded and replayable; failures are investigated, never retried away; if G4 time hurts, run the repeat counts nightly and 5 × per PR only with an explicit waiver (none planned) |
| Replacement blocklist source or licence unclear | NFR-10 unmet | §4 fallback (unfiltered NCSC 100k, already the template's vetted source) |
| Increments run over one session (estimates uncalibrated) | Longer cycle time | Split again at the story boundary (each increment lists stories in backlog order); flow metrics feed the first SLE |
| Should scope | +8 story units | Owner lever (backlog.md): drop US-05 (0b), US-13/US-14 (1b), US-24 (3c), US-34/US-35 (4b), about −1.3 sessions. Dropping US-24 means `searchCustomers`, `bookForCustomer` and `addToWaitlistForCustomer` become unused (contract change); US-39's AC-39.5 then needs a self-booking variant |

## Sources
- Pack: `stacks/angular-spring-postgres/stack.yaml`, `templates/app/{frontend/nginx/proxy.inc, scripts/gate.sh, scripts/lib/traceability.mjs, backend/src/test/java/com/example/app/ContractConformanceIT.java, backend/src/main/resources/security/common-passwords.txt}`, `core/scripts/apply-pack.mjs` (factory repo, read 2026-12-21).
- Mailpit API v1 OpenAPI document: https://raw.githubusercontent.com/axllent/mailpit/develop/server/ui/api/v1/openapi.json (accessed 2026-12-21: `GET /api/v1/messages`, `GET /api/v1/search?query=`, `GET /api/v1/message/{id}` with `latest`, `DELETE /api/v1/messages`).
- Mailpit search filters: https://mailpit.axllent.org/docs/usage/search-filters/ (accessed 2026-12-21: `to:"…"`, `subject:"…"`; address-only matching not shown ⚠️).
