# Architecture: Studio Booking

Method: architecture-expertise (C4, modular monolith, STRIDE, NFR strategy). Self-check against critic-rubrics architecture-review.md D1–D4 at the end. Architect, P4/P6, 2026-12-21.

**Inputs:**
- Approved SRS (A1, 2026-12-21, with the note "Accept the re-estimate of 17.7 sessions (15–20, worst case 26) with the 87% Must scope"), with `02-requirements.md` … `06-screens.md`, `backlog.md` and `docs/legal/obligations.md`.
- `docs/design/stack-decision.md`: pack `angular-spring-postgres` (Angular 22 + Material, Spring Boot 4.2 on Java 25, PostgreSQL 18 + Flyway, springdoc 3.x), modules `auth` + `user-admin` (adapted), Mailpit locally, $0 on the owner's Mac.
- The pack template (`stacks/angular-spring-postgres/templates/app`, read 2026-12-21).

**Companion files:** `data-model.md`, `api/openapi.yaml` (46 operations), ADR-001..ADR-007 in `adr/`. The development plan (P7) is not part of this document.

**The design in five lines:**
1. One Spring Boot modular monolith (8 business modules plus `common`/`config`) behind the pack's nginx, which serves the Angular SPA and proxies `/api`. One PostgreSQL database.
2. Session cookie + double-submit CSRF cookie (§4.1). Every request re-reads the account (roles, epoch, 12 h limit). `/me` endpoints are scoped to the session, so another customer's record is simply not found.
3. Seats and waitlists change only under a per-class row lock, with time read after the lock is granted. Triggers and CHECK constraints make overbooking and the other NFR-04 invariants impossible at the database level (ADR-001).
4. Business times live in one `StudioTime` component (America/New_York; elapsed hours, calendar days and months; DST-safe class starts) (ADR-003).
5. Emails go through a transactional outbox to SMTP (Mailpit in the pilot). Jobs run in-process with catch-up (ADR-002, ADR-005).

## 1. System context (C4 level 1)
```mermaid
flowchart LR
    visitor["Visitor<br/>(anyone, ~1,000/month)"]
    customer["Customer<br/>(adult with an account, ≤ 300)"]
    staff["Staff<br/>(Admin = studio owner, Teacher)"]
    operator["Operator<br/>(factory owner: installs, backs up)"]
    sb["Studio Booking<br/>web app: schedule, bookings,<br/>waitlists, back office"]
    mail["Email transport<br/>pilot: Mailpit on the Mac<br/>later: SMTP provider (A4)"]
    inbox["Customer and staff inboxes<br/>(pilot: none reached)"]

    visitor -->|"browses schedule, signs up (HTTPS later)"| sb
    customer -->|"books, cancels, waits, manages data"| sb
    staff -->|"classes, rosters, attendance, staff accounts"| sb
    operator -->|"env config, docker compose, backups, restore"| sb
    sb -->|"SMTP: transactional emails"| mail
    mail -.->|"later only"| inbox
```
No third-party origin is contacted by browsers or the server (NFR-15). There are no payments and no analytics. The only outbound connection is SMTP.

## 2. Containers (C4 level 2)
```mermaid
flowchart TB
    browser["Browser<br/>Angular 22 SPA (Material, custom theme)<br/>public + customer + staff + admin areas, lazy-loaded"]
    subgraph host["Owner's Mac: docker compose (later: one VPS + Caddy TLS edge)"]
        web["web: nginx<br/>static SPA, CSP + security headers,<br/>X-Robots-Tag, login rate limit,<br/>reverse proxy /api"]
        api["api: Spring Boot 4.2 / Java 25<br/>REST /api/v1 (OpenAPI 3.1), Spring Security session + CSRF,<br/>Spring Modulith modules, @Scheduled jobs, outbox sender"]
        db[("db: PostgreSQL 18<br/>Flyway migrations, triggers + constraints")]
        mailpit["mailpit: local SMTP catcher + web UI<br/>(127.0.0.1:8025 only)"]
        vol1[("volume db-data")]
        vol2[("volume closure-log<br/>(outside DB backups)")]
        vol3[("volume api-logs<br/>(30-day rolling)")]
    end
    browser -->|"HTTP(S) same origin :8080"| web
    web -->|"HTTP /api/*"| api
    api -->|"JDBC (Hikari, 10 conns)"| db
    api -->|"SMTP :1025 (compose network)"| mailpit
    db --- vol1
    api --- vol2
    api --- vol3
```
| Container | Technology (pack) | Responsibility | Requirements |
|---|---|---|---|
| Browser SPA | Angular 22, Material, TS 6.0; client generated from `openapi.yaml` | All screens SCR-01..17; formats studio time; never decides a deadline | FR-01..08, FR-19, FR-32, FR-91..93, NFR-02, NFR-18, NFR-19 |
| web | nginx (pack image) | Serves hashed static files; CSP `self` with nonce and Trusted Types; `X-Robots-Tag: noindex` on static responses; per-IP login rate; proxies `/api` | NFR-15, NFR-29, NFR-12 (outer layer) |
| api | Spring Boot 4.2, Java 25, virtual threads | Every rule, every authorisation check, jobs, email outbox | All FRs with an endpoint, NFR-03..17 |
| db | PostgreSQL 18 | Single source of truth; invariants as constraints and triggers | NFR-03, NFR-04, NFR-07, NFR-14 |
| mailpit | `axllent/mailpit` (A1-approved addition) | Captures every email in the pilot; E2E reads it through its API | ASSUMPTION-14, NFR-21 |

## 3. Module map
### 3.1 Backend (Spring Modulith application modules, package `com.<org>.studiobooking`)
| Module | Capability | Owned tables | Public interface (root package + `dto` named interface) | May depend on | FRs |
|---|---|---|---|---|---|
| `common` (OPEN, shared kernel) | Errors (RFC 9457), paging, ETags, `BaseEntity` + auditing, `StudioTime`, `TransactionRetry`, `JobRunRecorder`, `SearchIndexingHeaderFilter`, principal type | `job_runs` | Technical only, no business rules | — | NFR-06, NFR-29 |
| `config` | SecurityConfig, scheduling switch, `Clock`, mail and datasource settings | — | — | anything | FR-81, NFR-11 |
| `studio` | Studio identity and contact from configuration | — | `StudioInfo`; `GET /studio` | common | FR-38, FR-93, FR-94 (data) |
| `accounts` | Identity: customer sign-up, email confirmation, link tokens, password policy, password reset and set, profile, email change, customer search | `accounts`, `account_tokens` | `AccountCredentials` (for `auth`), `CustomerDirectory` (active check, contacts, search), `StaffAccountStore` (staff primitives with locking), `AccountActivity`, `AccountErasure`, the event `PasswordSetByLink` (heard by `auth`, FR-17); **port** `ConfirmationEmailLimit` (implemented by `auth`, NFR-12); DTOs | common, notifications | FR-09..14, FR-20..24, FR-71, FR-75, FR-96 (sign-in, confirmation) |
| `auth` (pack) | Sign-in, sign-out, current user, CSRF, `AbuseLimiter`, `AccountSessionFilter`, password change | — | — (web only); implements `ConfirmationEmailLimit` | accounts, common | FR-15..18, FR-25, FR-79 (effect), NFR-11, NFR-12 |
| `staff` (pack `user-admin`, adapted) | Staff accounts: list, invite, role, deactivate; first-admin invitation at start-up | — (uses `StaffAccountStore`) | — (web and start-up only) | accounts, classes, notifications, common | FR-73, FR-74, FR-76..81 |
| `classes` | Class lifecycle and schedule reading: create, edit, delete, cancel, capacity; public schedule and details; staff class list; teacher picker | `classes` | `ClassCatalogue` (read models), `ClassLocks` (`lockForSeatChange(id)` → `ClassSeatSnapshot`), `TeachingSchedule`; **port** `ClassSeatHooks` (implemented by `booking`) | accounts, common | FR-01..06, FR-54..66, FR-95 |
| `booking` | Seat allocation, bookings, waitlist, promotion, attendance, rosters, My bookings, cut-off job | `bookings`, `waitlist_entries`, `attendance_marks` | `SeatReleases` (release all for a customer, for closure), `BookingRecords` (export and anonymise for a customer or a class); implements `ClassSeatHooks` | classes, accounts, notifications, common, studio (the phone in `too-late-to-cancel`) | FR-26..46, FR-61 and FR-63 (seat side), FR-67..70, FR-72 |
| `notifications` | Email outbox, templates, sender job | `email_outbox` | `Notifications.enqueue(EmailRequest)` (`Propagation.MANDATORY`) | studio, common | FR-47..53, FR-85 (send), FR-94, NFR-08, NFR-28 |
| `privacy` | Data download, account closure, daily retention run, closure log | `account_closures` | `AccountClosure` | accounts, booking, notifications, common | FR-82..89, FR-96 (backstop), NFR-17 |

```mermaid
flowchart LR
    auth --> accounts
    staff --> accounts
    staff --> classes
    staff --> notifications
    classes --> accounts
    booking --> classes
    booking --> accounts
    booking --> notifications
    booking --> studio
    privacy --> accounts
    privacy --> booking
    privacy --> notifications
    accounts --> notifications
    notifications --> studio
```
(`common` is used by every module and omitted from the graph.)

**Boundary rules, enforced by the pack's tooling (NFR-22):**
- `ApplicationModules.of(Application.class).verify()` (G2/G3): no cycles, and no access to another module's internal types. The graph above is a DAG.
- ArchUnit layer rules: controller → service → repository → entity; entities and repositories never leave their module; no `@Transactional` on controllers.
- One extra ArchUnit rule for this app: only the `booking` and `classes` modules may use `ClassLocks` and `ClassSeatHooks`, so seat-changing code can't appear elsewhere. `classes` needs them because its own commands (edit, capacity, cancel) take the class lock (§5) and it holds the port's no-op.
- **The port breaks the classes ↔ booking cycle.** Cancelling a class (FR-63) and raising capacity (FR-61) are `classes` commands that must change bookings *in the same transaction*. `classes` defines the `ClassSeatHooks` interface (`beforeClassCancelled(snapshot, now, actor)`, `afterCapacityIncreased(snapshot, now, actor)`); `booking` implements it. A synchronous interface call is used deliberately, not an event, so the work can never be moved after commit by accident. Before slice 2 (no bookings yet), a no-op implementation in `classes` is active through `@ConditionalOnMissingBean`.
- **A second port keeps `accounts` free of `auth`.** Only `accounts` knows whether an address is confirmed, and only `auth` holds the abuse counters. `accounts` declares `ConfirmationEmailLimit` and calls it after judging the address; `auth` implements it (ADR-007, CR-2).
- **Cross-module foreign keys** are listed in `data-model.md`. The database triggers that keep `classes` counters in step with `bookings` and `waitlist_entries` are the one documented exception to "a module writes only its own tables" (ADR-001).
- **Pack module adaptation:** the template's `users` package splits into `accounts` (entity, repository, password policy, provider support) and `staff` (the user-admin controller, service, DTOs and tests). Its `/users` contract paths are replaced by `/admin/staff-accounts`, and its SecurityConfig matcher becomes `/api/v1/admin/**` → `ADMIN` (ADR-004).

### 3.2 Frontend (Angular feature folders, Sheriff tags; mirror the backend)
Routes follow the UX sitemap (`ux/navigation.md` §1; reconciled at A2 fix round 1, OI-1/C-2). SPA routes and API paths are separate name spaces: the back office lives under `/office/*` in the SPA, while its API stays `/api/v1/staff/**` and `/api/v1/admin/**`.

| Area (tag) | Screens | Routes | Loads |
|---|---|---|---|
| `core` | App shell, auth state signal store, guards (`authGuard`, `roleGuard`, `guestGuard`), CSRF bootstrap, `StudioDatePipe`, error interceptor mapping problem slugs to messages | — | eager |
| `shared/ui`, `shared/data` | Design-system components; generated API client | — | eager |
| `feature-public` | SCR-01, SCR-02, SCR-10, SCR-17 | `/`, `/classes/:id`, `/privacy`, `/terms`, `/accessibility`, `**`; `/booking-rules`, `/visit` (C-4, accepted) | eager, kept small (NFR-02) |
| `feature-account` | SCR-03..07 | `/sign-up`, `/sign-in`, `/confirm-email#token=…`, `/forgot-password`, `/set-password#token=…` (token in the fragment, C-1) | lazy |
| `feature-customer` | SCR-08, SCR-09 | `/my/bookings`, `/my/account` (role CUSTOMER) | lazy |
| `feature-staff` | SCR-11..14, SCR-16 | `/office/classes` (staff home), `/office/classes/new` (`?copyOf=:id` for copy), `/office/classes/:id`, `/office/classes/:id/edit`, `/office/profile` (role STAFF) | lazy |
| `feature-admin` | SCR-15 | `/office/staff` (role ADMIN) | lazy |

Rules:
- Features never import each other (Sheriff).
- Public features are SSR-ready per stack-decision §5: no direct `window`, `document` or `localStorage`; `DOCUMENT` is injected; browser-only code runs in `afterNextRender`.
- Every route has a unique `title`. Real `<a routerLink>` links throughout.
- FR-19's return path is a `return` query parameter on `/sign-in` (`/sign-in?return=/classes/…`), accepted only if it is a relative in-app path (starts with a single `/`, not `//`, no scheme); anything else falls back to the role's home (open-redirect guard, test in 2a). No browser storage is used.

## 4. Authentication and authorisation
### 4.1 Mechanism (pack standard, spring-expertise security.md; ADR-004, ADR-007)
- **Session cookie** `SESSION`: HttpOnly, SameSite=Lax, Secure whenever HTTPS (`SESSION_COOKIE_SECURE`). The id is rotated at sign-in. 60 min idle (`server.servlet.session.timeout: 60m`, changed from the template's 30 m). 12 h absolute, enforced by `AccountSessionFilter` (NFR-11).
- **CSRF:** a double-submit cookie with the pack's repository bean. Only `GET /auth/csrf` issues the `XSRF-TOKEN` cookie. Spring Security's `csrf.spa()` preset is not used: it loads the token on every request, so any response could issue a cookie, and parallel first requests got different tokens. The SPA reads `XSRF-TOKEN` and sends `X-XSRF-TOKEN` on every state-changing request. Sign-in and sign-out clear the cookie and the SPA fetches a new one. Login, sign-up and the link endpoints are CSRF-protected too (login-CSRF).
- **Whose action it is (ADR-009):** every state-changing `/me` request carries `X-Account-Id`, the account the form, list or dialog was loaded for. One filter, after Spring Security's `AuthorizationFilter`, compares it with the session's account before Spring MVC sees the request: missing or malformed → 400, another one → 409 `different-account`. It is never looked up and never selects an account.
- **Passwords:** delegating encoder (bcrypt). Policy 15–64 characters with no composition rules (raised from the template's 12), checked against the bundled blocklist. ⚠️ The template list must hold ≥ 10,000 entries (NFR-10, ASSUMPTION-23); slice 0 checks its size and source and replaces it if smaller.
- **Abuse limits:** in-memory, keyed by hashed email, by mailbox for the "+" variants of an address (confirmation emails), or by IP (ADR-007). A password set through an emailed link ends the address's sign-in block and clears its failures; the per-IP count stays. nginx keeps the per-IP login rate as the outer layer. A customer's own bookings are limited too, 20 an hour and 5 of the same class in 24 hours, counted from the `bookings` rows; joining waitlists has the same limits, counted from `waitlist_entries` (NFR-12, CR-3, ADR-007 point 5).
- **`AccountSessionFilter`** re-reads the account on every authenticated request: gone, not Active, epoch changed or > 12 h → 401 `session-ended`; otherwise it rebuilds the authorities from the current role (FR-79). "End all sessions" means incrementing `session_epoch` (FR-21, FR-25, FR-77; closure deletes the row, FR-84).

### 4.2 Roles → enforcement points
| Role | Authorities | URL rule (SecurityConfig, deny by default) | Method rule |
|---|---|---|---|
| Visitor | — | `permitAll`: `GET /studio`, `GET /classes/**`, `GET /auth/csrf`, `POST /auth/{login,sign-up,link-checks,email-confirmations,email-confirmations/resend,password-resets,password-sets}` | — |
| Customer | `ROLE_CUSTOMER` | `/api/v1/me/**` → `hasRole('CUSTOMER')` | `@PreAuthorize("hasRole('CUSTOMER')")` on `me` services; every query has `customer_id = :principalId` |
| Teacher | `ROLE_TEACHER`, `ROLE_STAFF` | `/api/v1/staff/**` → `hasRole('STAFF')` | `@PreAuthorize("hasRole('STAFF')")` |
| Admin | `ROLE_ADMIN`, `ROLE_STAFF` | `/api/v1/admin/**` → `hasRole('ADMIN')`; plus everything under staff | `@PreAuthorize("hasRole('ADMIN')")` |
| Any signed-in user | — | `POST /auth/logout`, `GET /auth/me`, `POST /auth/password-change` → `authenticated()` | own account only |
| Anything else | — | `/api/**` not listed → `denyAll`; non-API → `denyAll` | — |

An Unconfirmed customer has no password and no session (FR-09, `ck_accounts_password_presence`), so every signed-in customer is Active. The booking transaction still checks status ACTIVE (§5).

### 4.3 Object-level authorisation (BOLA)
| Resource | Rule | How it is enforced | Negative tests (NFR-13; AC ids) |
|---|---|---|---|
| Customer's account, profile, data, closure | Own only | No id in `/me/*` paths; the service takes the principal's id | AC-25.3, AC-34.4, AC-35.3, AC-36.3, AC-37.5 |
| Booking (customer view and cancel) | Own only; others' → 404 | `findByIdAndCustomerId(id, principalId)`; never load then compare | AC-20.4, AC-21.4 |
| Waitlist entry (view and leave) | Own only; others' → 404 | `findByIdAndCustomerId` | AC-27.3 |
| Booking and joining for oneself | The body has no customer field; unknown JSON properties → 400 (`fail-on-unknown-properties`); `X-Account-Id` naming another account → 409 (ADR-009) | DTO shape; header filter | AC-18.8, AC-26.8 |
| Rosters, waitlists, attendance, staff booking and cancel | Any class or booking, staff only | URL + method role | AC-02.5, AC-22.3, AC-23.3, AC-24.6, AC-32.3, AC-33.6 |
| Class create, edit, cancel, capacity, delete, copy | Staff only | URL + method role | AC-08.6, AC-11.4, AC-12.5, AC-13.3, AC-14.3, AC-30.4, AC-31.4 |
| Staff accounts | Admin only; queries fixed to staff roles, so a customer id answers 404 | URL + method role + `role IN ('TEACHER','ADMIN')` in every query | AC-03.6, AC-04.5, AC-05.3 |
| Customer personal data for staff | Only roster, waitlist and search (≤ 10, ≥ 3 chars, Active only); no list, no export. A cancelled class shows those cancelled with it, never those who had cancelled before | Absence of endpoints + bounded search | AC-22.4, AC-24.3 |

The qa-engineer generates one negative test per `x-roles` exclusion and per `x-ownership` rule in `openapi.yaml`. G4 fails if an operation has none (NFR-13).

## 5. Concurrency design: seats and waitlists (ADR-001)
**Strategy:**
- Every command that can change a class's seats or waitlist takes the class row lock (`SELECT … FOR UPDATE`, bounded by `lock_timeout = 3s`) before it reads the clock.
- It then decides every rule with that one time and writes in the same transaction. Promotion runs inside the freeing command.
- PostgreSQL triggers maintain `confirmed_count` and `waiting_count`, and CHECK constraints, partial unique indexes and guard triggers make overbooking, double holds, activity on Cancelled classes and re-terminated entries impossible even if code is wrong.
- **Seat math in write paths (ADR-001 §7):** decisions use the `ClassSeatSnapshot` record that `lockForSeatChange` reads from the database with `FOR UPDATE`, as the first access to the class in the transaction, minus a local `SeatLedger` (`released`, `added`). Free seats = `capacity` − (`snapshot.confirmedCount` − `released` + `added`). They never use the counter fields of a managed `Class` entity: the triggers update the row, not the persistence context, so those fields are stale after a flush (over-promotion → CHECK failure → 500). Commands that also update the class row load or refresh the entity after the lock and ignore its counters.

| Command (endpoint or job) | Locks, in order | Time checks with the locked `now` (rules) | Writes and side effects |
|---|---|---|---|
| Book for self or for a customer (`POST /me/bookings`, `POST /staff/classes/{id}/bookings`) | class → account (conditional UPDATE) | Scheduled; `now < start`; seats left ≥ 1 (from the locked snapshot, below); no Confirmed and no Waiting before the cut-off (RULE-01..03, RULE-08) | In this order: (1) if `now ≥ cut-off` and the customer has a Waiting entry: entry → NOT_PROMOTED (no email), flushed. (2) **First** `UPDATE accounts SET last_booking_at = now, inactivity_warned_at = NULL, deletion_due_at = NULL WHERE id = ? AND role = 'CUSTOMER' AND status = 'ACTIVE'` (FR-30, FR-96). **0 rows → refuse and insert nothing**: account gone → 401 `session-ended` (self) or 422 `customer-not-active` (staff); not Active → 401 `session-ended` (self) or 422 `customer-not-active` (staff). The UPDATE waits for a concurrent closure and re-checks its `WHERE`, so a closed account can never reach the INSERT (ADR-001 §2). (3) **Then** insert the booking with `cancel_by = start − 24 h`; its FK check is on a row already held, so no 23503. (4) Enqueue BOOKING_CONFIRMED |
| Cancel own (`POST /me/bookings/{id}/cancel`) | class → booking row | `now ≤ cancel_by` (RULE-04, RULE-09) | Booking → CANCELLED_BY_CUSTOMER; enqueue BOOKING_CANCELLED; `fillFromWaitlist` |
| Staff cancel (`POST /staff/bookings/{id}/cancel`) | class → booking row | `now < start` (RULE-05) | → CANCELLED_BY_STAFF; email the customer only (FR-52); `fillFromWaitlist` |
| Join (self or staff) | class | Scheduled; full; `now < cut-off` and `waitlist_closed_at IS NULL`; no holds | Insert entry (sequence `queue_no`); return position |
| Leave | class → entry row | — (any time while Waiting) | Entry → LEFT; positions shift by rank |
| `fillFromWaitlist(class, now)` (inside the above) | already held | `now < cut-off` and `waitlist_closed_at IS NULL` `free` = snapshot − ledger (above), computed once; fetch at most `free` WAITING entries by `queue_no` in one query; for each in order: entry → PROMOTED, account activity UPDATE (before the insert, as for Book), insert booking (source PROMOTION, `cancel_by` per RULE-09), `added + 1`, enqueue SEAT_PROMOTED (FR-44). Test: 2 seats freed with 3 waiting → exactly 2 promoted (`MultiSeatPromotionIT`) |
| Capacity change (`PUT /staff/classes/{id}`) | class | Not started; `capacity ≥ confirmed_count` (FR-62) | Update; on increase, `ClassSeatHooks.afterCapacityIncreased` → `fillFromWaitlist` (FR-61) |
| Start or duration edit | class | Not started; `confirmed_count = 0 AND waiting_count = 0` (FR-59, FR-60) | Update; recompute `identity_retained_until`; a changed start clears `waitlist_closed_at` (ADR-001 §6) |
| Class cancel (`POST /staff/classes/{id}/cancel`) | class | `now < start` | `ClassSeatHooks.beforeClassCancelled`: bulk bookings → CANCELLED_BY_STUDIO, entries → CANCELLED_BY_STUDIO, enqueue CLASS_CANCELLED each; then class → CANCELLED and `waitlist_closed_at` set (the CHECK requires zero counts) |
| Waitlist closure job | class (one per transaction) | `now ≥ cut-off` | Entries → NOT_PROMOTED; enqueue WAITLIST_CLOSED; set `waitlist_closed_at` (FR-45, FR-50) |
| Account closure (customer or inactivity) | affected classes in id order → account `FOR UPDATE` → re-check | per class: `now < start` for "future" | Cancel future bookings and leave entries with `fillFromWaitlist` per class; anonymise; delete account; enqueue ACCOUNT_CLOSED (ADR-006) |
| Attendance mark | booking row `FOR UPDATE` | `start ≤ now ≤ attendanceWindowEnd(start)` (RULE-12) | Upsert mark (FR-69) |

**Why these locks cannot deadlock each other:** the global order is classes (ascending id) → accounts. Closure pre-reads its class set and retries if that set changed. Anything PostgreSQL still detects is retried by `TransactionRetry` (40P01, 55P03, 40001; 3 attempts) and then answered 503 `busy`.

**Double submits (NFR-05):** a repeated book or join finds the first one under the lock and answers 409 with `existingId`, which the SPA renders as the booked or waiting state. A repeated cancel or leave answers 200 unchanged. The SPA also disables the action button while a request is pending.

**How races are tested:** ADR-001 "How races are tested" (`LastSeatConcurrencyIT` × 50, `MixedOperationsConcurrencyIT` × 20 with ≥ 20 snapshot checks, `MultiSeatPromotionIT` (2 freed seats, 3 waiting), the self-booking case of `ClosureVsBookingConcurrencyIT`, plus one direct-SQL test per constraint and trigger).

## 6. Scheduled jobs (ADR-002)
| Job | Cadence | Meets | Catch-up |
|---|---|---|---|
| `waitlist-closure` | every 60 s | ≤ 5 min after each cut-off (NFR-09, FR-45) | First run at start-up picks up all overdue classes |
| `email-sender` | every 15 s | ≥ 5 retries over 24 h (NFR-08) | Pending rows survive restarts |
| `daily-run` | 03:00 studio time | FR-86..89, NFR-28, NFR-17 prune | Start-up check of `job_runs.last_succeeded_due_at` runs a missed slot within 60 s (NFR-09) |

Jobs are guarded against overlapping themselves, process small batches in short transactions, log counts and IDs only, and are disabled in tests (`app.jobs.enabled=false`), where they are invoked directly with a fixed `Clock`.

## 7. Time handling (ADR-003)
- Storage and API use instants (UTC `timestamptz` and RFC 3339 `Z`). Staff send class starts as studio-local `startLocal`; the server resolves them and refuses DST-skipped and DST-repeated times (FR-95).
- `common.time.StudioTime` is the only place that computes cancel-by (−24 h elapsed), cut-off (−2 h elapsed), the attendance window end (+7 calendar days), recent classes (−30 calendar days), retention (+24 calendar months), inactivity (+23 months), the deletion date (+30 days) and unconfirmed expiry (+7 days). Calendar arithmetic uses `ZonedDateTime.plusX(...).withEarlierOffsetAtOverlap()`; gaps move forward (time rule 3).
- "Now" is `Instant.now(clock)` after the lock (time rule 1). PostgreSQL `now()` is never used for a rule, because it is the transaction start time.
- The SPA displays every time with `Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', timeZoneName: 'short' })` in one pipe, so EST and EDT are shown whatever the viewer's zone (FR-06). Server responses include derived deadlines (`cancelBy`, `promotionCutoff`, `cancelByIfBookedNow`), so the SPA never computes one.
- Tests: the `StudioTimeTest` boundary table holds every example in RULE-04, RULE-08, RULE-09, RULE-12 and RULE-17 plus 14 Mar and 7 Nov 2027 at −1 s, 0 s and +1 s (NFR-06). API tests use a `MutableClock` bean.

## 8. Email (ADR-005)
- `Notifications.enqueue` writes `email_outbox` in the business transaction. The sender claims due rows with `SKIP LOCKED`, renders text + HTML from Java text-block templates (escaped), sends via `spring-boot-starter-mail` to `MAIL_HOST`, and retries at 1 m, 5 m, 30 m, 2 h, 6 h and 15 h before marking the row FAILED and logging its id. An email that is no longer true is SKIPPED (ADR-005 §2).
- "No seat came free" says (from 2c-fix): "No seat came free before the waitlist closed. If one is free now, you can book it on the class page." Heading and subject stay (AC-29.1).
- Sender name = studio name; subject = event + class or account; footer = studio name and postal address (FR-94). Links use `APP_PUBLIC_BASE_URL`, with tokens in the URL fragment.
- Mailpit runs in compose (SMTP on the internal network, UI on `127.0.0.1:8025`). E2E reads delivered mail through its API, including the first admin's set-password link (FR-73).
- Mailpit's store holds copies of every email, so it falls under the 30-day limit of L-32: `MP_MAX_AGE=30d` and `MP_MAX_MESSAGES=500`, and no `MP_DATABASE`, so the store is a temporary file deleted when the container stops (data-model.md "Retention and deletion"; Mailpit runtime options, accessed 2026-12-21).
- Staff receive only set-password and reset emails (FR-52, ASSUMPTION-24). Outbox rows are deleted 30 days after they finish (NFR-28).

## 9. Threat model (STRIDE-lite)
### 9.1 Data flows and trust boundaries
```mermaid
flowchart LR
    subgraph internet["Untrusted: Internet / any browser"]
        u["Visitor, customer, staff browser"]
        att["Attacker (bots, credential stuffing,<br/>curious customer, stolen session)"]
    end
    subgraph edge["Boundary 1: edge (nginx; later Caddy TLS)"]
        n["nginx: static + /api proxy"]
    end
    subgraph app["Boundary 2: application (api container)"]
        a["Spring Boot API<br/>authn, authz, rules, jobs"]
    end
    subgraph data["Boundary 3: data (compose network + volumes)"]
        d[("PostgreSQL")]
        cl[("closure-log volume")]
        lg[("api-logs volume")]
    end
    subgraph out["Boundary 4: outbound"]
        m["SMTP (Mailpit / provider)"]
    end
    op["Operator (env, backups)"]
    u -->|"HTTPS later; cookies + CSRF header"| n
    att -.-> n
    n -->|"HTTP + X-Forwarded-For (overwritten)"| a
    a -->|"JDBC, least-privilege app role"| d
    a --> cl
    a --> lg
    a -->|"SMTP"| m
    op -->|"docker compose, .env, pg_dump"| data
```

### 9.2 Threats and responses
Rating = likelihood × impact for this app before mitigation (H/M/L). Every response is a requirement or a test.
| ID | Element or flow | Threat (STRIDE) | Rating | Response (mitigate unless stated) | Requirement / test |
|---|---|---|---|---|---|
| S-1 | `POST /auth/login` | Credential stuffing or brute force against customers and staff (S) | **H** | Blocklisted 15–64 char passwords; 5 failures per email per 15 min → 423 (known and unknown alike); 30 per IP per 15 min; nginx per-IP rate; generic message; dummy-hash timing | NFR-10, NFR-12, FR-16, FR-17; AC-02.2, AC-02.3; ADR-007 |
| S-2 | Session cookie | Session theft or fixation (S) | M | HttpOnly, SameSite=Lax, Secure on HTTPS; id rotation at sign-in; 60 min / 12 h; epoch kill on reset, deactivation, closure and password change; HSTS off localhost (A4) | NFR-11, NFR-24; FR-21, FR-77; AC-04.1, AC-06.3, AC-35.1 |
| S-3 | Emailed links | Token guessing, replay or leakage (S) | M | 256-bit random tokens, SHA-256 at rest, single use, superseded by newer, 24 h / 60 min / 72 h; opening a link changes nothing until its form or button is used, so a mail scanner can't use it up; setting or changing a password cancels a pending email change; token in URL fragment (not logged or sent in Referer); link-check rate limited | FR-12..14, FR-20, FR-21, FR-25, FR-74; AC-06.4, AC-06.5, AC-16.2, AC-16.3, AC-01.3, AC-34.5; ADR-004 |
| S-4 | First-admin bootstrap | Operator misconfiguration escalating an existing customer (S/E) | L | Bootstrap only creates or reuses an *Invited* admin; refuses if the email belongs to an Active customer or other staff; an Unconfirmed sign-up with it is deleted, never turned into staff, and its link dies; no password in env | FR-73; AC-01.1..01.5; ADR-004 |
| S-5 | Sign-up | Account pre-hijacking: a stranger signs up with someone else's address and keeps access after the link is opened (by the owner or by a mail scanner), or blocks the address (S) | M | No password, session or pending change exists before the mailbox is proven (CHECK in the database); the password is chosen through the emailed link; a repeated sign-up or a reset request sends the owner a new link; staff invitations, the first admin and email changes take the address over; the person who sets the password confirms being 18 or older and agrees to the terms; at most 5 confirmation emails per address per hour, and 5 shared by its "+" variants, so a block on an address always leaves a working link to it | FR-09, FR-11, FR-12, FR-14, FR-24, FR-73, FR-76, NFR-12; AC-01.5, AC-03.8, AC-15.6, AC-16.1, AC-16.5, AC-16.6, AC-34.6; ADR-004, ADR-007 |
| T-1 | Seat and waitlist commands | Race conditions overbooking a class or breaking waitlist order (T, integrity) | **H** | Per-class lock + time after lock; trigger counters + CHECK; partial unique indexes; guard triggers; retries | FR-27, FR-44, NFR-03, NFR-04; `LastSeatConcurrencyIT`, `MixedOperationsConcurrencyIT`; ADR-001 |
| T-2 | All mutating endpoints | CSRF from another site (T) | M | SPA CSRF token on every POST, PUT and DELETE including login and sign-up; SameSite=Lax | NFR-11; security test per mutating operation (403 `csrf-token`) |
| T-3 | Request bodies | Mass assignment (e.g. `customerId` on own booking, `role` on profile) (T/E) | M | Explicit request DTOs with `additionalProperties: false`; Jackson `fail-on-unknown-properties`; server sets owner and role | AC-18.8, AC-26.8; G5 contract conformance |
| T-4 | Emails | Header injection or HTML injection via names and class titles (T) | M | CR/LF stripped from header values; Jakarta Mail encodes subject; all template values HTML-escaped; plain-text alternative | FR-94; `EmailTemplateTest` with hostile input |
| T-5 | Class title and description, customer names | Stored XSS in SPA screens (T/I) | M | Angular interpolation only (no `innerHTML` and no `bypassSecurityTrust*`, lint-banned); CSP `script-src 'self'` + Trusted Types | NFR-15; G2 lint, G6 Semgrep, ZAP baseline |
| T-6 | Clock | Client-supplied times deciding deadlines (T) | L | Server clock only; no time input except staff `startLocal` | NFR-06; time-boundary tests |
| R-1 | Bookings, entries, marks, classes, staff accounts | "I never cancelled that" or "who marked No-show?" (R) | M | Actor + time on every change (`created_by`, `cancelled_by`, `ended_by`, `first_marked_by`, `updated_by`; system = nil UUID); correlation id in logs and problems | NFR-14; `AuditTrailIT` |
| I-1 | `/me/*`, booking and entry ids | BOLA: one customer reads or changes another's booking, entry or account (I/E) | **H** | Principal-scoped queries; 404 for others' records; ids are UUIDv7 (non-enumerable) | FR-35, NFR-13; AC-20.4, AC-21.4, AC-25.3, AC-27.3, AC-34.4, AC-35.3, AC-36.3, AC-37.5 |
| I-2 | Staff surfaces | Bulk extraction of customer PII by a staff account or a stolen staff session (I) | M | No customer list or export; search needs ≥ 3 chars and returns ≤ 10, name + email only, Active only; rosters only per class; staff sessions follow the same limits | FR-71, FR-90; AC-22.4, AC-24.3 |
| I-3 | Sign-up, reset, login responses | Account enumeration (I) | M | Same reset and resend answer; same sign-up answer for a new and an unconfirmed address; a link check names the account's address only for a valid password link, whose holder can already set the password; lockout applies to unknown emails; sign-up duplicate message **accepted** (ASSUMPTION-19, owner decision) | FR-16, FR-20; AC-06.2 |
| I-4 | Logs, errors | PII or secrets in logs or error bodies (I) | M | IDs only; emails never logged; no stack traces or messages in errors (template); outbox logs ids | NFR-16; `LogPiiTest` (captures logs during the E2E-like IT and greps for fixture emails and names) |
| I-5 | Backups, closure log, Mailpit | Erased data surviving; local mailbox exposing tokens (I) | M | Backup retention ≤ 30 days; closure-log replay; Mailpit UI bound to 127.0.0.1, store capped at 30 days (`MP_MAX_AGE=30d`) and not persisted; disk encryption on the Mac (FileVault) ⚠️ operator runbook | NFR-07, NFR-17; restore drill |
| I-6 | Public pages | Sample data indexed by search engines (I/content integrity) | L | `X-Robots-Tag: noindex` on 100% of responses until A4; `robots.txt` blocks nothing | NFR-29; AC-09.7 |
| I-7 | Repository | Secrets or real personal data committed (I) | M | `.env.example` with dummy values; gitleaks (G6); fixture scan for reserved domains and 555-01xx numbers | NFR-27; G6, CI scan |
| D-1 | Login, link and search endpoints | Floods (D) | M | nginx per-IP rate + API limits; search min length + `LIMIT 10` + trigram index | NFR-12; G8 |
| D-2 | Hot class lock | Many writes to one class starving others (D) | L | `lock_timeout` 3 s, statement timeout 10 s, 3 retries then 503; locks per class (no global lock) | NFR-01; G8 |
| D-3 | Lists | Unbounded queries (D) | L | `size ≤ 100`; roster ≤ 30 by CHECK; search ≤ 10 | D4.3; G4 |
| D-4 | `POST /me/bookings`, `POST /me/waitlist-entries` | A script books and cancels in a loop, or two accounts cancel and rejoin a full class in turn: rows and emails without end (D) | M | At most 20 own bookings an hour and 5 of the same class in 24 hours, then 429; the same for waitlist joins (ADR-007 point 5); nginx per-IP rate | NFR-12; API tests with fixed clock, `BookingLimitConcurrencyIT`, `WaitlistJoinLimitIT` (G4); OI-J1 |
| E-1 | Roles | Customer gains staff rights; teacher gains admin (E) | **H** | Deny-by-default URL rules + `@PreAuthorize`; roles re-read per request; role-kind trigger forbids customer ↔ staff; admin-only role changes; RULE-20 under lock | FR-81, NFR-13; AC-02.5, AC-03.6, AC-04.5, AC-05.3; `trg_accounts_role_kind` test |

**Rated high (4):** S-1 credential stuffing, T-1 seat races, I-1 BOLA, E-1 privilege escalation. Each has automated tests in G4 and is re-checked by the security review (G9).

### 9.3 Residual risks
| Risk | Why accepted | Owner |
|---|---|---|
| No second factor for staff (ASSUMPTION-27) | Owner decision; 2 staff; strong passwords and lockout | Studio owner (re-decide at A4) |
| Sign-up reveals that an email is registered (ASSUMPTION-19) | Owner decision for clarity | Studio owner |
| A sign-in lock that ends early shows an attacker who caused it that the address has an account and its password was just set (CR-1) | Needs constant probing in the same 15 minutes; sign-up already reveals registration (ASSUMPTION-19) | Studio owner |
| An account can start with a name and phone number that a stranger typed (CR-2). This can happen to someone who never signed up and follows the link, and to someone who did: if a stranger signs up again with Ana's address, Ana's own link says "replaced, use the most recent email", and the newest link belongs to the stranger's details | Ana holds the only password and can correct both in My account (US-25, built in 4a); staff could call a wrong number until then. The email says to ignore it if they didn't sign up | Studio owner |
| A mistyped address reaches a stranger (CR-2). If Eve types someone else's address by mistake, the owner of that mailbox gets the link, can set a password, and then sees the name and phone number Eve typed. "Go back and correct it" on the sign-up page starts a second sign-up and doesn't cancel the first | Accepted openly. The link dies after 24 hours; the holder can ask for a new one until the unfinished account is deleted, 7 days after its latest sign-up (deletion is built in 4b, before the site goes online). At risk are one name and one phone number, and no booking. Nothing proves that whoever corrects the address also made the first sign-up, so a cancel button would let anyone cancel other people's sign-ups | Studio owner |
| A stranger can use up the 5 confirmation emails of an address, and can do so again every hour (CR-2). Its owner then gets no new link for up to an hour at a time | The last link sent to that address is less than an hour old, works for its 24 hours, and lets the owner finish; the page says to try again in an hour. A mailbox gets at most 10 such emails an hour | Studio owner |
| Someone who signs up with a "+" address (`ana+pottery@`) can be kept out for as long as a stranger keeps using up the count its variants share, without having a working link (CR-2) | Rare; signing up with the plain address still works. A count per variant would let a stranger flood the mailbox without limit | Studio owner |
| In-memory counters and sessions reset on restart | Single instance; attacker can't trigger restarts | Operator |
| A stolen customer session can download that customer's data | Same as any session theft; no re-auth required by FR-82 | Studio owner (re-decide at A4) |
| Rare duplicate emails after a crash | At-least-once delivery | Factory |
| Pilot runs over HTTP on localhost | Nothing public before A4; HSTS + TLS at A4 (NFR-24) | Operator at A4 |

## 10. NFR strategy: NFR → tactic → verifying gate
| NFR | Tactic | Verified by |
|---|---|---|
| NFR-01 API p95 read < 500 ms, write < 800 ms, 50 VU, 10× data | Indexed queries for every list (data-model indexes); counters on `classes` (no aggregates); bounded pages; DTO projections; ≤ 3 statements per list page; short lock-held sections; Hikari 10 + virtual threads | G4 query-count tests; G8 k6 against the generated 10× set (`perf/`) |
| NFR-02 LCP ≤ 2.5 s, INP ≤ 200 ms, CLS ≤ 0.1 | Small eager public bundle, lazy other areas; one API call per public page; self-hosted font; reserved space for cards (CLS) | G8 Lighthouse (mobile emulation) on schedule, class details, My bookings |
| NFR-03 1 seat, 20 parallel → 1 Confirmed, 50 runs | Class row lock + `ck_classes_confirmed_within_capacity` (ADR-001) | `LastSeatConcurrencyIT` (G4, slice 2) |
| NFR-04 200 mixed ops × 20 runs keep invariants | Lock + lock order + triggers + partial unique indexes + `waitlist_closed_at`; time after lock | `MixedOperationsConcurrencyIT` (G4, slice 3; closure added in slice 4) |
| NFR-05 double submit within 2 s changes state once, no error page | Under-lock duplicate detection → 409 with `existingId`, idempotent cancel and leave; button disabled while pending | API tests + E2E (AC-18.7) |
| NFR-06 deadlines on server, studio time, ±1 s incl. DST 2027 | `StudioTime` + injected `Clock` read after lock (ADR-003) | `StudioTimeTest`, boundary API tests (G3/G4) |
| NFR-07 RPO ≤ 24 h, RTO ≤ 2 h | Daily `pg_dump` (operator runbook, 30-day rotation); documented restore + closure replay | Restore drill at deploy-prep (G10 evidence) |
| NFR-08 ≥ 5 retries over 24 h; failure doesn't undo change | Transactional outbox; 6 retries at 1 m … 15 h; FAILED logged by id (ADR-005) | `EmailOutboxRetryIT` with a failing SMTP stub (G4); AC-28.7 |
| NFR-09 waitlist closure ≤ 5 min; daily jobs; catch-up ≤ 5 min | 60 s closure poll from boot; daily-run slot check at start-up (ADR-002) | `WaitlistClosureJobIT` (AC-28.9, AC-29.1), `DailyRunCatchUpIT` (G4) |
| NFR-10 NIST 800-63B-4 passwords | 15–64, no composition, blocklist ≥ 10,000 (slice 0 verifies), bcrypt via delegating encoder | Unit tests + G9 review |
| NFR-11 secure cookie, CSRF, rotation, 60 min / 12 h | Pack session + double-submit CSRF cookie (§4.1); 60 m timeout; `AccountSessionFilter` 12 h | Security ITs (G4), G9 |
| NFR-12 5/15 min per email, 30/15 min per IP, 5/h reset requests per address, 5/h confirmation emails per address and 5/h shared by its "+" variants | `AbuseLimiter` (ADR-007) + nginx rate | API tests with fixed clock (G4) |
| NFR-13 server-side role and ownership; negative test per cell | URL + method rules; principal-scoped queries; `x-roles`/`x-ownership` in the contract | Authz-negative ITs generated per operation (G4) |
| NFR-14 actor + time on every change | Audit columns + business actor columns; system = nil UUID | `AuditTrailIT` (G4) |
| NFR-15 no third-party origins; CSP self; necessary cookies only | Pack nginx CSP + Trusted Types; self-hosted assets; cookies `SESSION`, `XSRF-TOKEN` only | E2E network check (no other origin), header test (G7) |
| NFR-16 no PII in logs; 30 days | IDs only, masked emails never logged; Logback rolling file `max-history: 30` on `api-logs`; console WARN+ with Docker `local` driver size cap ⚠️ (confirm in slice 0 that console copies cannot outlive 30 days, else console logging off in `full` profile) | `LogPiiTest` (G4) + config review (G9) |
| NFR-17 erased data gone from backups ≤ 30 days; replay closures | Backup retention ≤ 30 days; off-DB closure log + replay mode (ADR-006) | Restore drill (deploy-prep) |
| NFR-18 WCAG 2.2 AA, 0 axe violations, keyboard journeys, 4.1.3, 2.5.8, 320 px | Material + factory a11y rules; live regions for booking results; focus management; 24 px targets | G7 axe per state + keyboard E2E; NVDA with Chromium run by a tool (`screen-reader/`), transcript read by an agent. Not covered: VoiceOver, other screen readers, a screen reader user |
| NFR-19 browsers and widths | Evergreen-only build targets | Playwright projects chromium, firefox, webkit, mobile (nightly G7) |
| NFR-20 UAT tasks without help, ≤ 5 min to booking | UX flows (P5); return-to-class after sign-in (FR-19) | UAT script (M5) |
| NFR-21 one `docker compose up`, env only, no external service | Compose with db, api, web, mailpit; `.env.example` | Deploy-prep rehearsal |
| NFR-22 0 boundary violations; coverage figures | Modulith verify + ArchUnit + Sheriff; pack JaCoCo/Vitest thresholds | G2, G3, G4 |
| NFR-23 privacy notice linked at sign-up; draft notes | SCR-03 links; legal pages carry the draft note (content, slice 2) | E2E AC-07.2, AC-15.5, AC-16.1, AC-40.1..4 (G7) |
| NFR-24 HTTPS + HSTS ≥ 1 year off localhost | Caddy edge at A4 (pack `docker-compose.prod.yml`) | Deploy-prep header test |
| NFR-25 safety | Not applicable (stated in SRS) | — |
| NFR-26 security programme + breach procedure in runbook | Runbook sections written at P13 | G10 document check + tabletop |
| NFR-27 sample data on reserved ranges | Seeds and fixtures use the shared fictional set | CI scan (G5/G6) |
| NFR-28 outbox deleted 30 days after finish | Daily-run step 6 on `ix_email_outbox_finished_at` | `RetentionDailyRunIT` (G4) |
| NFR-29 `X-Robots-Tag: noindex` on 100% of responses until A4 | One setting `APP_SEARCH_INDEXING` (default `false`). nginx adds the header in `security-headers.inc`; the API adds it in `SearchIndexingHeaderFilter` (first in the chain, so errors and 401/403/404 carry it too); the nginx `/api/` location adds none, so it is never duplicated. `robots.txt` is absent or `Allow: /` | AC-09.7 header test on the six response kinds (G7). ⚠️ The A4 switch-off relies on nginx omitting a header whose value is empty, which the nginx docs do not state (https://nginx.org/en/docs/http/ngx_http_headers_module.html, accessed 2026-12-21); the A4 test must assert absence |

## 11. Requirements → endpoint / UI map (every FR)
"UI" = implemented in the SPA only. "System" = job or start-up, no endpoint. Priority Must unless marked (S) = Should.

| FR | Module | Endpoint(s) or mode |
|---|---|---|
| FR-01, FR-02 | classes | `GET /classes` |
| FR-03 | classes, booking | `GET /classes` (`availability`, `waitlistOpen`); join via `POST /me/waitlist-entries` |
| FR-04 | classes | `GET /classes`, `GET /classes/{classId}` (`status`, `availability` CANCELLED) |
| FR-05 | classes | `GET /classes/{classId}` |
| FR-06 | UI + studio | `StudioDatePipe`; `GET /studio` (`timeZone`); all times as instants |
| FR-07 | UI | Demo notice in the public shell |
| FR-08 | UI | Footer links; legal pages SCR-10 (static content) |
| FR-09, FR-10, FR-11 | accounts | `POST /auth/sign-up` (201 / 400 / 409 `email-in-use`; a repeated sign-up replaces an Unconfirmed one) |
| FR-12 | accounts | `POST /auth/password-sets` (CONFIRM_EMAIL) |
| FR-13 | accounts | `POST /auth/link-checks`; `POST /auth/password-sets` (422); `POST /auth/email-confirmations/resend` |
| FR-14 | accounts | `POST /auth/email-confirmations/resend`, `POST /auth/sign-up` and `POST /auth/password-resets` |
| FR-15, FR-16, FR-17 | auth | `POST /auth/login` (200 / 401 / 423); FR-17 also `POST /auth/password-sets` (ends the lock) |
| FR-18 | auth | `POST /auth/logout` |
| FR-19 | UI | Guard + `?return=` on `/sign-in`; uses `POST /auth/login` |
| FR-20 | accounts | `POST /auth/password-resets` (an Unconfirmed customer gets a new sign-up link) |
| FR-21 | accounts | `POST /auth/password-sets` (RESET_PASSWORD) |
| FR-22 | accounts | Password policy in `POST /auth/password-sets`, `POST /auth/password-change` |
| FR-23 | accounts | `GET /me/profile`, `PUT /me/profile` (If-Match) |
| FR-24 (S) | accounts | `POST /me/email-change`; `POST /auth/email-confirmations` (CHANGE_EMAIL) |
| FR-25 (S) | auth | `POST /auth/password-change` |
| FR-26 | booking | `POST /me/bookings` |
| FR-27 | booking | Every seat command (§5, ADR-001) |
| FR-28 | booking | `POST /me/bookings` → 409 `class-full` (+ `waitlistOpen`) |
| FR-29 | booking | `POST /me/bookings`, `POST /me/waitlist-entries` → 409 `already-booked` / `already-waiting` |
| FR-30 | auth, UI | `POST /auth/login` → 401; sign-in page note; new link via `POST /auth/password-resets` |
| FR-31 | booking | → 422 `class-started` / `class-cancelled` |
| FR-32 | UI + classes | `GET /classes/{classId}` (`cancellableOnlineIfBookedNow`) → warning before confirming |
| FR-33 | booking | `GET /me/booking-items?scope=UPCOMING`; `GET /me/class-states/{classId}`; `GET /me/bookings/{id}`; `GET /me/waitlist-entries/{id}` |
| FR-34 | booking | `GET /me/booking-items?scope=PAST` |
| FR-35 | booking, accounts | All `/me/*` (404 for others' records) |
| FR-36 | booking | `cancelBy` set at insert (`MyBooking.cancelBy`) |
| FR-37, FR-38 | booking | `POST /me/bookings/{bookingId}/cancel` (200 / 422 `too-late-to-cancel` + `studioPhone`) |
| FR-39 | booking | `POST /staff/bookings/{bookingId}/cancel` |
| FR-40, FR-41, FR-42 | booking | `POST /me/waitlist-entries` (201 / 409 `seats-available` / 422 `waitlist-closed`) |
| FR-43 | booking | `POST /me/waitlist-entries/{entryId}/leave` |
| FR-44 | booking | Side effect of the cancel endpoints, capacity change and closure |
| FR-45 | booking | System: `waitlist-closure` job |
| FR-46 | booking | `POST /me/bookings` after the cut-off |
| FR-47 | notifications | Side effect of `POST /me/bookings`, `POST /staff/classes/{id}/bookings` |
| FR-48 | notifications | Side effect of promotion |
| FR-49 | notifications | Side effect of both cancel endpoints (not of closure) |
| FR-50 | notifications | System: `waitlist-closure` job (not for the FR-26 path) |
| FR-51 | notifications | Side effect of `POST /staff/classes/{id}/cancel` |
| FR-52 | notifications | Rule: booking emails go to the customer only (test) |
| FR-53 | notifications | System: outbox retries |
| FR-54, FR-55 | classes | `POST /staff/classes` (201 / 400) |
| FR-56 | classes | `GET /staff/teachers`; teacher validation in create and update |
| FR-57 | classes | `GET /staff/classes?period=UPCOMING` and `period=RECENT` |
| FR-58, FR-59, FR-60 | classes | `PUT /staff/classes/{classId}` (422 `time-locked`) |
| FR-61 | classes, booking | `PUT /staff/classes/{classId}` (capacity up → promotion) |
| FR-62 | classes | `PUT /staff/classes/{classId}` → 422 `capacity-below-booked` + `lowestAllowed` |
| FR-63 | classes, booking | `POST /staff/classes/{classId}/cancel` |
| FR-64 (S) | UI | Copy = new-class form prefilled from `GET /staff/classes/{classId}` |
| FR-65, FR-66 (S) | classes | `DELETE /staff/classes/{classId}` (204 / 422 `class-has-history`) |
| FR-67 | booking | `GET /staff/classes/{classId}/roster` |
| FR-68 | booking | `GET /staff/classes/{classId}/waitlist` |
| FR-69, FR-70 | booking | `PUT /staff/bookings/{bookingId}/attendance` (200 / 422 window) |
| FR-71 (S) | accounts | `GET /staff/customers?q=` |
| FR-72 (S) | booking | `POST /staff/classes/{classId}/bookings`, `POST /staff/classes/{classId}/waitlist-entries` |
| FR-73 | staff | System: first-admin invitation at start-up |
| FR-74 | staff | `POST /admin/staff-accounts`; `GET /admin/staff-accounts`, `GET /admin/staff-accounts/{staffId}` |
| FR-75 | accounts | `POST /auth/password-sets` (SET_PASSWORD) |
| FR-76 | staff, accounts | `POST /admin/staff-accounts` → 409 `email-in-use`; an Unconfirmed customer account gives way |
| FR-77, FR-78 | staff | `POST /admin/staff-accounts/{staffId}/deactivate` (200 / 422) |
| FR-79, FR-80 (S) | staff | `PUT /admin/staff-accounts/{staffId}/role` (If-Match; 422 `last-admin`) |
| FR-81 | config, auth | SecurityConfig + `@PreAuthorize` on every `/staff` and `/admin` operation (403 without data) |
| FR-82 | privacy | `GET /me/data-export` |
| FR-83, FR-84 | privacy | `POST /me/closure` |
| FR-85 | privacy, notifications | Side effect of closure (customer and inactivity) |
| FR-86, FR-87, FR-88, FR-89 | privacy | System: `daily-run` |
| FR-90 | accounts, staff | Constraint: no list or export endpoint; search bounded; staff list fixed to staff roles |
| FR-91, FR-92, FR-93 | UI | Legal page content (slice 2, US-40); contact data from `GET /studio` |
| FR-94 | notifications | Email templates (sender, subject, footer) |
| FR-95 | classes | `POST` / `PUT /staff/classes` → 400 `nonexistent-local-time` / `ambiguous-local-time` |
| FR-96 | accounts, booking, privacy | Login and every booking creation clear the warning; daily-run backstop |

All 87 Must FRs are mapped; 9 Should FRs are mapped too (FR-24, 25, 64, 65, 66, 71, 72, 79, 80).

## 12. Deployment view and configuration
- **Pilot (committed scope):**
  - `docker compose --profile full up` on the owner's Mac runs `db`, `api`, `web` and `mailpit`.
  - Volumes: `db-data`, `closure-log` and `api-logs`.
  - Ports: `127.0.0.1:8080` (web) and `127.0.0.1:8025` (Mailpit UI). The database stays on `127.0.0.1` only (pack).
  - Backups: daily `pg_dump`, kept 30 days (operator runbook, NFR-07).
- **Later (A4, separate approval):** the same images on one VPS with the pack's `docker-compose.prod.yml` and a Caddy TLS edge (HSTS ≥ 1 year), off-host backups, an SMTP provider and `APP_SEARCH_INDEXING=true`. See stack-decision §2 and §6.
- **Environment variables** (`.env.example` holds dummy values only):

| Variable | Purpose | Default (local) |
|---|---|---|
| `DB_URL`, `DB_USERNAME`, `DB_PASSWORD` | Database | pack |
| `APP_ADMIN_EMAIL` | First admin to invite (FR-73) | `owner@example.com` |
| `APP_PUBLIC_BASE_URL` | Links in emails | `http://localhost:8080` |
| `MAIL_HOST`, `MAIL_PORT`, `MAIL_USERNAME`, `MAIL_PASSWORD` | SMTP | `mailpit`, `1025`, empty |
| `APP_STUDIO_NAME`, `APP_STUDIO_ADDRESS` (lines separated by `;`), `APP_STUDIO_PHONE`, `APP_STUDIO_EMAIL` | Studio identity (fictional, ASSUMPTION-16) | sample values from the content inventory |
| `APP_SEARCH_INDEXING` | `false` → `X-Robots-Tag: noindex` everywhere (NFR-29) | `false` |
| `APP_CLOSURE_LOG_DIR`, `APP_REPLAY_CLOSURES` | Closure log and restore replay (ADR-006) | `/var/lib/studio-booking/closure-log`, `false` |
| `APP_JOBS_ENABLED` | Scheduled jobs | `true` |
| `SESSION_COOKIE_SECURE` | Secure cookie flag | `false` locally, `true` in prod |

`APP_ADMIN_INITIAL_PASSWORD` from the template is removed (ADR-004). Connections run with `lock_timeout=3s` and `statement_timeout=10s` (Hikari `connection-init-sql`). The app's database role owns its schema; there is no superuser at runtime ⚠️ (the pack's compose uses one role; slice 0 checks whether a separate migration role is worth it for a single-tenant pilot and records the answer).

## 13. Integrations
| System | Direction | Failure handling |
|---|---|---|
| SMTP (Mailpit; provider at A4) | Out | Outbox retries over 24 h; the business change is never rolled back; FAILED rows logged by id (ADR-005) |
| Browser `Intl` time-zone data | — | Server sends instants + derived deadlines; display only |
| None other | — | No webhooks, payments, analytics or third-party scripts (NFR-15) |

## 14. Open issues and conflicts (no `open-issues.md` written: outside this task's write scope; the orchestrator files them)
| # | Item | Impact | Proposed owner and action |
|---|---|---|---|
| OI-1 | The UX page specs (P5) were written in parallel. Route names, refusal copy (the problem `detail` texts take the AC wording) and state lists had to be reconciled | Low | **Routes reconciled** (A2 fix round 1): §3.2 now follows `ux/navigation.md` (`/office/*`, `?return=`), as dev-plan §10 and C-2 state. Token in the fragment remains conflict C-1 (dev-plan §11), settled at A2 |
| OI-2 | Pack template `nginx/proxy.inc` appends `X-Forwarded-For` (`$proxy_add_x_forwarded_for`), so the client IP can be forged behind a private-range peer ⚠️ (ADR-007) | Medium (NFR-12 per-IP limit) | Slice 0 overrides it in this app; the orchestrator raises a factory pack fix |
| OI-3 | The template's bootstrap admin needs a password in env; this app invites instead (FR-73). E2E and k6 harnesses must obtain the admin through Mailpit's API | Low | Slice 0 (backend-dev + qa) |
| OI-4 | No requirement covers re-sending an expired staff invitation (other than the first admin, FR-73). Workaround: deactivate the Invited account (frees the email) and invite again | Low | Product-owner: decide whether a Should story "Resend invitation" is wanted |
| OI-5 | Sign-up does not start a session. Settled by CR-2: customers choose a password through the emailed link, then sign in | Low | None |
| OI-6 | The template's password blocklist size and source are unverified against NFR-10's ≥ 10,000 | Medium | Slice 0 checks and replaces it if needed |
| OI-7 | Unknown SPA routes are served `index.html` with status 200 (soft 404). AC-09.7 is met (header present). A real 404 status needs SSR (stack-decision T1) | Low | Revisit at A4 with SSR |
| OI-8 | Account closure makes data download impossible afterwards | Low | ux copy on SCR-09 suggests downloading first |

## 15. ADRs
| ADR | Decision | Status |
|---|---|---|
| [ADR-001](adr/ADR-001-seat-allocation-concurrency.md) | Per-class row lock, time after lock, DB-enforced invariants, retry | accepted |
| [ADR-002](adr/ADR-002-scheduled-jobs.md) | In-process `@Scheduled` jobs with a run log and catch-up | accepted |
| [ADR-003](adr/ADR-003-time-zone-handling.md) | Instants everywhere; studio rules in `StudioTime`; local start resolved by the server | accepted |
| [ADR-004](adr/ADR-004-accounts-and-staff-invites.md) | One accounts table; staff invited by link; per-request account check (user-admin adaptation) | accepted |
| [ADR-005](adr/ADR-005-email-outbox.md) | Transactional outbox + Boot mail starter; Mailpit locally (covered by A1) | accepted |
| [ADR-006](adr/ADR-006-account-closure-and-closure-log.md) | Closure deletes the account; anonymised = null customer; off-DB closure log | accepted |
| [ADR-007](adr/ADR-007-abuse-limits-in-memory.md) | In-memory sign-in and link-request limits | accepted |

None needs a human decision. The only technology outside the pack is Mailpit, approved at A1. `spring-boot-starter-mail` is a Boot-managed starter within the pack's framework (ADR-005).

## 16. Self-check (critic-rubrics architecture-review.md)
| Check | Result |
|---|---|
| D1.1 C4 context + container, consistent with the stack decision | §1, §2 (pack containers + Mailpit) |
| D1.2 Each feature owned by one module; DAG | §3.1 table and graph; Modulith verify |
| D1.3 Every FR mapped | §11: 96/96 |
| D1.4 ADRs for non-obvious decisions | 7 ADRs |
| D1.5 NFR strategy per quantified NFR | §10: 29/29 |
| D2.1 STRIDE incl. BOLA | §9; I-1 rated high with tests |
| D2.2 PII per field, retention | `data-model.md` tables + retention table |
| D2.3 Payments | Not applicable (no payments) |
| D2.4 Auth matches the pack | Session kept; deviations in §4.1 (CSRF without the `csrf.spa()` preset), ADR-004 and ADR-007 |
| D3.1 PK, audit, version, constraints | Every table in `data-model.md` |
| D3.2 FK indexes; each index names its query | `data-model.md` index table |
| D3.3 Forward-only migrations | Migration plan per slice; the one replacement happens before any merge |
| D3.4 States enforced centrally | CHECKs + guard triggers + one transition method per entity |
| D4.1 Contract lints clean, covers Musts | **Machine-validated** with Redocly CLI 2.97.0 on 2026-12-21: valid, 0 warnings after the 429 fix. G5 re-runs the lint on every gate |
| D4.2 Problem Details with slugs | `ProblemDetail.type` slug catalogue; every operation lists its 4xx |
| D4.3 Bounded collections | Paged lists ≤ 100; roster ≤ 30; search ≤ 10; teachers ≤ 100 |
| D4.4 ETag/If-Match where edits race | Class edit, profile edit, staff role; commands are decided under lock instead (§5) |
| D4.5 Authorisation per operation | `x-roles` + `x-ownership` on all 46 operations; negative tests from §4.3 |
