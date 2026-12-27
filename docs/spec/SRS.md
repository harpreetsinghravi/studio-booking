# Software Requirements Specification: Studio Booking

IEEE 29148-inspired. No TBDs in Must scope; NFRs quantified.

| | |
|---|---|
| Version | 1.4 for change request CR-3 (parts A, B and C) · 2026-12-26; before it 1.3 for CR-2 · 2026-12-23, 1.2 for CR-1 · 2026-12-22 and 1.1 for A1 · 2026-12-21 · product analyst (P3; A1 fix round 1 after the spec-critic, `.factory/reports/product-analyst-a1-fixes.md`) |
| Status | Draft for the spec-critic and approval A1 |
| Approved scope | Proposal (A0 approved 2026-12-21), `docs/client/proposal.md` |
| How to read it | This document consolidates and points. The requirement text lives in one place only: business, functional and non-functional requirements and business rules in `02-requirements.md`, roles in `03-roles-permissions.md`, stories and acceptance criteria in `04-user-stories.md`, state models in `05-workflows.md`, screens in `06-screens.md`. Where this document and those files disagree, those files win and this document is corrected. |

## 1. Introduction

### 1.1 Purpose
Specifies what Studio Booking must do and how well, for the architect (P3b/P4), the designers, the developers and testers who build and verify it, and the studio owner who approves it at A1. A developer and a tester who never met the owner can build and verify the product from this document and the files it references.

### 1.2 Scope
Studio Booking is a custom web app for one small pottery studio in New York City (fictional, factory pilot). It has three parts:
- **Public site:** anyone sees the upcoming classes with seats left and each class's details.
- **Customer area:** adults sign up, book one seat per class, see their bookings, cancel up to 24 hours before a class, join and leave waitlists, and manage their own data (correct, download, close the account).
- **Back office:** staff (admin and teachers) create and manage classes, see rosters and waitlists, cancel bookings for customers, book for customers, mark attendance; the admin manages staff accounts.

Behind them, the system allocates seats without overbooking, promotes waitlisted customers automatically, emails customers about every change, and applies the retention rules.

**Product goal** (`01-discovery.md`): customers of a small pottery studio see upcoming classes and book, cancel or wait for a seat themselves, and staff run the schedule, rosters and attendance without phone or email back-and-forth.

| # | Outcome | Measure | Verified by |
|---|---|---|---|
| O1 | Customers self-serve | 100% of UAT bookings, cancellations and waitlist joins completed by the customer persona with no staff action | UAT script (M5) |
| O2 | No overbooking | 0 classes with Confirmed bookings > capacity; 1 seat left and 20 simultaneous requests → exactly 1 Confirmed (NFR-03) | Concurrency test |
| O3 | Freed seats fill themselves | 100% of seats freed before the promotion cut-off go to the first Waiting entry in the same operation (NFR-04) | Integration test + E2E |
| O4 | Pilot | `release-audit.mjs` READY at A3 with every slice's review loop closed | Gate report |

Payment happens at the studio; the app takes no money. Out of scope: §7.

### 1.3 Definitions (glossary)
This is the project's single glossary (ubiquitous language). It supersedes the draft in `01-discovery.md`. Status names are the UI labels.

| Term | Meaning | Not to be confused with |
|---|---|---|
| Studio | The single pottery studio running the classes, in New York City (Q-10) | Room, wheel |
| Studio time | America/New_York local time, used for every displayed and computed time, always shown with its zone abbreviation (EST/EDT) (FR-06, ASSUMPTION-15) | The viewer's local time |
| Now | The server's clock; the browser's clock never decides a deadline (NFR-06). For a change, the time read once by the transaction that stores it (time rule 1, `02-requirements.md`) | Device time |
| Elapsed / calendar time | Offsets in hours and minutes count real elapsed time (24 h, 2 h, durations, link lifetimes); offsets in days and months end at the same local studio time on the target date (7 days, 30 days, 23 and 24 months). Time rules 2–3, ASSUMPTION-35 | Each other across a DST change |
| Visitor | Anyone using the site without signing in (ROLE-visitor) | Customer |
| Customer | An adult (18+) with a customer account (ROLE-customer) | Staff |
| Staff | Studio people using the back office: admin and teachers | Operator |
| Admin | The studio owner's staff role: everything a teacher can do plus staff-account management (ROLE-admin) | Operator |
| Teacher | A staff member who leads classes and is named on them (ROLE-teacher) | Admin |
| Operator | The factory owner, who installs, updates, backs up and hosts the app outside it; no in-app role (PA-02) | Admin |
| System | Scheduled jobs and automatic actions (promotion, waitlist closure, retention runs); recorded as actor "system" (NFR-14) | A role |
| Class | One scheduled session with title, description, start, duration, teacher, capacity and optional price (RULE-13); status Scheduled or Cancelled; "Started" is derived (start ≤ now) | Course (several sessions; out of scope, Q-12) |
| Class start (T) | The date and time the class begins, in studio time; must exist exactly once in studio time, so the DST-skipped and DST-repeated local hours are refused (FR-95) | Time a booking was made |
| Capacity | Maximum number of Confirmed bookings for a class, 1–30 | Seats left |
| Seat | One place in a class for one customer | Booking |
| Seats left | Capacity minus Confirmed bookings, never below 0 (RULE-01) | Waitlist length |
| Full | A Scheduled class with 0 seats left | Cancelled class |
| Schedule | The public list of classes from now on, in start order (RULE-15) | Roster, class list |
| Class list | The back-office list of upcoming classes and those started in the last 30 days (FR-57) | Schedule |
| Booking | A customer's claim on one seat in one class; status Confirmed, Cancelled by customer, Cancelled by staff, Cancelled by studio | Waitlist entry |
| Cancel-by time | The last moment the customer may cancel online: T − 24 elapsed hours (RULE-04), or the promotion cut-off for a booking promoted after that moment (RULE-09) | Promotion cut-off |
| Late cancellation | A cancellation after the cancel-by time; only staff can make it, until T (RULE-05) | No-show |
| Cancel a booking | End one customer's booking | Cancel a class (ends all its bookings and waitlist entries) |
| Waitlist | The ordered list of customers waiting for a seat in a full class | Roster |
| Waitlist entry | One customer's place on a waitlist; status Waiting, Promoted, Left, Not promoted (UI "Waitlist closed, no seat"), Cancelled by studio | Booking |
| Waitlist position | 1-based rank of a Waiting entry by join time | |
| Promotion | Automatic conversion of the earliest Waiting entry into a Confirmed booking when a seat frees before the cut-off, in the same operation (RULE-07) | Staff booking for a customer |
| Promotion cut-off | T − 2 elapsed hours: promotion stops and the waitlist closes; from then a Waiting entry no longer blocks its customer from booking a free seat (RULE-08) | Cancel-by time |
| Roster | Staff view of a class's Confirmed customers (name, email, phone, booking time) and its waitlist; for a Cancelled class, the customers whose booking or place the class cancellation ended (RULE-11; CR-3, part B) | Schedule |
| Attendance mark | Staff record of Attended or No-show for one Confirmed booking, settable from T until T + 7 days (RULE-12) | Booking status |
| Attendance window | T to the same local studio time 7 calendar days later, both ends included (RULE-12) | |
| No-show | A Confirmed customer marked as not attending; no automatic consequence and no fee (ASSUMPTION-12, ASSUMPTION-32) | Late cancellation |
| Customer account status | Unconfirmed (signed up, no password chosen yet through the emailed link; can't sign in) · Active · Warned (Active with a pending deletion date after 23 months without activity; any activity clears it, FR-96) · Closed (identity erased) · Deleted (Unconfirmed account removed 7 days after its latest sign-up, or when its address goes to a staff member or to another customer's confirmed email change) | Staff account status |
| Activity (customer account) | The email confirmation, a sign-in by the customer, or a booking created for the account by anyone (customer, staff, promotion), dated when the booking is made (RULE-17, ASSUMPTION-36) | A class taking place |
| Staff account status | Invited (set-password link sent) · Active · Deactivated (permanent; email and password erased, name kept) | |
| Confirmation link / reset link / set-password link | Single-use emailed links valid 24 hours / 60 minutes / 72 hours; a new link supersedes older ones (ASSUMPTION-21) | |
| Account closure | Customer-initiated (password re-entered) or inactivity-triggered end of an account: future bookings cancelled, entries Left, identity erased (RULE-18) | Deactivation (staff) |
| Anonymise | Remove the link between a booking, waitlist entry or attendance mark and the customer's identity, keeping counts (FR-86) | Delete |
| Data download | The customer's own data as a JSON file (FR-82) | Export (none exists for staff, FR-90) |
| Daily run | The once-a-day system job for anonymisation, inactivity warnings and closures, and unconfirmed-account deletion (FR-86..89) | Waitlist closure job (every few minutes) |
| Email outbox | The system's record of emails to send, with retries (NFR-08, NFR-28) | Local test mailbox |
| Local test mailbox | The tool on the owner's Mac that captures every email in the pilot; nothing reaches real addresses (ASSUMPTION-14) | Email provider |
| Demo notice | "Demo studio: classes, teachers and people are sample data", on every public page (FR-07) | |
| Legal pages | Privacy notice, terms of booking and accessibility statement, each marked as a draft awaiting legal review (FR-08, FR-91..93, NFR-23) | |

### 1.4 References
- `docs/spec/00-idea.md`, `idea-brief.md`, `01-discovery.md` (goal, impact map, risks, edge cases), `02-requirements.md`, `03-roles-permissions.md`, `04-user-stories.md`, `05-workflows.md`, `06-screens.md`, `backlog.md`, `assumptions.md`, `open-questions.md`.
- `docs/client/proposal.md` (A0), `docs/content/content-inventory.md`, `docs/legal/obligations.md` (legal register, P3).
- Factory: requirements-method and requirements-expertise skills; legal-compliance-expertise pack (2026-12-21); NIST SP 800-63B-4 (https://pages.nist.gov/800-63-4/sp800-63b.html, accessed 2026-12-21); WCAG 2.2.

### 1.5 Conventions
IDs are stable and never reused: `BR`, `FR` (EARS wording), `NFR` (ISO/IEC 25010, each with a number and a verification method), `RULE`, `ROLE`, `US`, `AC-nn.m` (Gherkin; become `@AC-nn.m` test tags), `SCR`, `ASSUMPTION`, `Q`, `PA` (proposal assumptions), `L` (legal register rows). Priority is MoSCoW. All dates and times are studio time.

## 2. Overall description

### 2.1 Product perspective
A new, self-contained web application with no predecessor and no data migration. It has a browser client and a server with a relational database; the server sends email and runs scheduled jobs. It integrates with no third-party service (§6).

### 2.2 Users and roles
Full matrix (39 capabilities × 4 roles, every cell decided): `03-roles-permissions.md`.

| Role | Who | Volume (Q-03) | Main tasks |
|---|---|---|---|
| ROLE-visitor | Anyone not signed in | ~1,000 visitors a month | Browse the schedule and class details, read legal pages, sign up, reset a password |
| ROLE-customer | Adult with a customer account | ≤ 300 accounts | Book, cancel, join and leave waitlists, see own bookings, manage own data |
| ROLE-teacher | Staff who teach | 1 (2 staff in total) | Classes, rosters, waitlists, attendance, cancel or book for a customer |
| ROLE-admin | The studio owner, not technical (PA-02) | 1 | Everything a teacher does plus staff accounts |

### 2.3 Operating environment
- **Pilot (committed scope):** runs only on the owner's Mac (Apple silicon) with one `docker compose up`, configured by environment variables, with no paid or external service (NFR-21, PA-01). Emails go to a local test mailbox (ASSUMPTION-14).
- **Later (not committed):** one small VPS at about $6–10 a month, as a separate cost decision with approval A4 (PA-01, proposal §5). HTTPS with HSTS is then required (NFR-24).
- **Clients:** latest two major versions of Chrome, Edge, Firefox and Safari on desktop, Safari on iOS, Chrome on Android; 320–1440 px wide (NFR-19).
- **Stack:** chosen at P3b by the architect and approved at A1. The idea brief's coverage check names the supported pack `angular-spring-postgres` (PA-04). `stack.lock.yaml` is written in slice 0. NFR-22's coverage figures are already copied from the pack's gate contract (A1 fix round 1); slice 0 confirms they are unchanged.

### 2.4 Constraints
| Constraint | Source |
|---|---|
| $0 per month in the pilot; nothing that costs money, no new external account (other than the pre-authorised public GitHub repository) | PA-01, PA-07, proposal §2 |
| Public repository: test data only, fictional names, reserved email domains and 555-0100..0199 phone numbers; no secrets | PA-05, PA-06, NFR-27, proposal R8 |
| Only a `supported` factory pack may build it; custom, distinctive design, never a template or site builder | ADR-012, ADR-013 |
| One studio, one time zone (America/New_York); US English; US dollars | Q-10, ASSUMPTION-10, ASSUMPTION-11 |
| Adults (18+) only; no children's data | Proposal out of scope, ASSUMPTION-01 |
| WCAG 2.2 AA on every screen | BR-09, NFR-18 |
| Privacy: EU/UK-GDPR-standard rights for every customer; legal obligations in `docs/legal/obligations.md`; legal texts are drafts until a lawyer reviews them | Q-10, NFR-23 |
| No deadline; owner time ~6–10 hours ⚠️ | PA-08, PA-10 |

### 2.5 Owner decisions
All 13 discovery questions are answered (owner, 2026-12-21: every recommended default accepted). Full text: `open-questions.md`.

| Q | Decision in one line |
|---|---|
| Q-01 | $0 now; up to ~$10/month if put online later |
| Q-02 | Studio owner uses staff screens only; factory owner operates |
| Q-03 | ~1,000 visitors/month, 2 staff, ≤ 300 accounts, ~15 classes/week of 6–12 seats, ~600 bookings/month |
| Q-04 | Cancel online until exactly 24 elapsed hours before start; after that staff cancel until start; no fee |
| Q-05 | Automatic promotion until 2 h before start; then the waitlist closes; late-promoted bookings cancellable until then |
| Q-06 | Email only, transactional only; no reminders; staff get no booking emails |
| Q-07 | Cancel a class any time before start; details editable; start/duration locked once anyone is booked or waiting; capacity up promotes, never below Confirmed; delete only if never booked |
| Q-08 | Roles Admin and Teacher; customer data only on rosters; no directory or export |
| Q-09 | Self-service closure and download; identity kept 24 months after a class; inactive accounts closed after a 30-day warning |
| Q-10 | NYC, America/New_York; GDPR-standard rights for all customers |
| Q-11 | One seat per customer per class; never booked and waiting at once; any number of different classes, but not more than 20 own bookings in one hour (NFR-12, CR-3) |
| Q-12 | Single sessions only; no multi-week courses |
| Q-13 | Staff may book a seat or waitlist place for an existing Active customer |

### 2.6 Assumptions and dependencies
Every assumption, with its impact (high: data model or core workflow; medium: a few FRs/ACs or screens; low: wording or one field). Full statement, reason, risk and who confirms: `assumptions.md` (ASSUMPTION-nn) and proposal §2 (PA-nn). All are presented to the owner at A1; none is high impact.

| ID | Assumption (short) | Impact |
|---|---|---|
| PA-01 | $0/month in the pilot; ~$10/month VPS later as a separate decision | — (confirmed) |
| PA-02 | Studio owner non-technical; factory owner operates | — (confirmed) |
| PA-03 | Volumes as Q-03 | — (confirmed) |
| PA-04 | Covered by supported pack `angular-spring-postgres`; confirmed at P3b/A1 | — |
| PA-05 | All content fictional and marked as sample data; no photography | — |
| PA-06 | Test data only | — |
| PA-07 | Public GitHub repository `studio-booking` (pre-authorised) | — |
| PA-08 | No deadline; owner answers as questions arrive | — |
| PA-09 | "UAT on staging" = production-like local environment ⚠️ | — |
| PA-10 | Owner time ~6–10 hours ⚠️ | — |
| ASSUMPTION-01 | Adult = 18+; checkbox at sign-up, confirmed again when the password is set (CR-2), no date of birth | low |
| ASSUMPTION-02 | Email + password sign-in; no social login | medium |
| ASSUMPTION-03 | Name, email, optional phone; email confirmed by choosing a password through the emailed link, before the first sign-in (CR-2) | medium |
| ASSUMPTION-04 | Staff accounts can't book; one email = one account | low |
| ASSUMPTION-05 | Class fields incl. optional informational price; copy instead of class types | medium |
| ASSUMPTION-06 | Capacity 1–30; duration 30 min–8 h in 15-min steps | low |
| ASSUMPTION-07 | No draft state; schedule shows all future classes | medium |
| ASSUMPTION-08 | Seat counts refresh on load/action; no live push | low |
| ASSUMPTION-09 | Unlimited waitlists by join time; leave any time; rejoin at the back; rebook after cancelling; both within NFR-12 (CR-3) | medium |
| ASSUMPTION-10 | One location; no overlap checks | low |
| ASSUMPTION-11 | US English, USD | low |
| ASSUMPTION-12 | Attendance tells the studio who came; 7-day window; no no-show consequence | medium |
| ASSUMPTION-13 | No third-party scripts or analytics; only strictly necessary cookies; no data sold or shared | medium |
| ASSUMPTION-14 | Pilot emails to a local test mailbox; real provider later (X-cost) | medium |
| ASSUMPTION-15 | All times in studio time with zone label | low |
| ASSUMPTION-16 | Studio fictional; name and identity proposed at A2 | low |
| ASSUMPTION-17 | All emails transactional; no marketing | low |
| ASSUMPTION-18 | My bookings shows upcoming then past/cancelled while retained | low |
| ASSUMPTION-19 | Duplicate-email sign-up message reveals registration | low |
| ASSUMPTION-20 | Unconfirmed accounts deleted 7 days after the latest sign-up | low |
| ASSUMPTION-21 | Link lifetimes 24 h / 60 min / 72 h, single-use | low |
| ASSUMPTION-22 | Sessions end after 60 min idle or 12 h | low |
| ASSUMPTION-23 | Bundled password blocklist ≥ 10,000 entries; no online check | low |
| ASSUMPTION-24 | Staff still receive account emails | low |
| ASSUMPTION-25 | Duration locked with start once booked or waiting | low |
| ASSUMPTION-26 | Staff can add to but not remove from a waitlist | low |
| ASSUMPTION-27 | No second factor for staff | medium |
| ASSUMPTION-28 | Staff deactivation is permanent | low |
| ASSUMPTION-29 | Class list shows upcoming + last 30 days | low |
| ASSUMPTION-30 | Reset requests limited to 5 per address per hour, confirmation emails to 5 per address per hour, sign-ups included, with one shared count of 5 for a mailbox's "+" variants (CR-2) | low |
| ASSUMPTION-31 | Studio replies to accessibility reports in 5 business days and to other privacy requests in one month (P3) | low |
| ASSUMPTION-32 | No fee for late cancellation or no-show; terms say so (P3) | low |
| ASSUMPTION-33 | Email outbox entries deleted 30 days after sent or final failure (P3) | low |
| ASSUMPTION-34 | Small business: < 10 staff, revenue far below $1 million, no data revenue, no EU/UK marketing; the legal thresholds rest on it (P3) | medium |
| ASSUMPTION-35 | Hours are elapsed time, days and months calendar time; DST-skipped or repeated class starts refused (A1 fix round 1) | low |
| ASSUMPTION-36 | Inactivity "activity" = email confirmation, sign-in, or a booking made for the account by anyone, dated when made (A1 fix round 1) | low |

**Dependencies:** stack and hosting decision (P3b, A1); visual direction and studio identity (A2, ASSUMPTION-16); content drafts C-01..C-21 (`content-inventory.md`); pack #1's first GitHub CI run (proposal R2).

## 3. Functional requirements
96 FRs (87 Must, 9 Should) in `02-requirements.md`, grouped by feature below. The time rules at the top of `02-requirements.md` (one server time per write; elapsed hours; calendar days and months; class starts that exist once) apply to every FR. Each FR lists its stories; each story lists its ACs. Business rules RULE-01..RULE-20 (with boundary examples) and field rules are in `02-requirements.md`; time windows per class are in `05-workflows.md` ("Time cut-offs per class").

| # | Feature | FRs | Stories | Key rules | Screens | Slice |
|---|---|---|---|---|---|---|
| 3.1 | Schedule and class information | FR-01..FR-07 | US-09, US-10 | RULE-01, RULE-15 | SCR-01, SCR-02 | 1 |
| 3.2 | Legal pages | FR-08, FR-91..FR-93 | US-07, US-40 | — | SCR-10 | 1, 2 |
| 3.3 | Customer accounts and sign-in | FR-09..FR-25 | US-02, US-06, US-15, US-16, US-17, US-25, US-34, US-35 | RULE-19 | SCR-03..SCR-07, SCR-09, SCR-16 | 0, 2, 4 |
| 3.4 | Booking (incl. no overbooking) | FR-26..FR-35 | US-18, US-19, US-20 | RULE-01..RULE-03, RULE-14 | SCR-02, SCR-08 | 2 |
| 3.5 | Cancellation | FR-36..FR-39 | US-20, US-21, US-23, US-28 | RULE-04, RULE-05, RULE-09 | SCR-02, SCR-08, SCR-13 | 2 |
| 3.6 | Waitlist and promotion | FR-40..FR-46 | US-26..US-29 | RULE-06..RULE-09 | SCR-01, SCR-02, SCR-08 | 3 |
| 3.7 | Notifications (email) | FR-47..FR-53, FR-94 | US-18, US-21, US-23, US-24, US-28, US-29, US-31, US-37 | Q-06 | (emails, `06-screens.md`) | 2–4 |
| 3.8 | Staff: classes | FR-54..FR-66, FR-95 | US-08, US-11..US-14, US-30, US-31 | RULE-10, RULE-13 | SCR-11, SCR-12 | 1, 3 |
| 3.9 | Staff: rosters, attendance, booking for customers | FR-67..FR-72 | US-22, US-24, US-32, US-33 | RULE-11, RULE-12, RULE-16 | SCR-13, SCR-14 | 2, 3 |
| 3.10 | Staff accounts | FR-73..FR-81 | US-01..US-05 | RULE-20 | SCR-07, SCR-15, SCR-16 | 0 |
| 3.11 | Privacy and retention | FR-82..FR-90, FR-96 | US-22, US-36..US-39 | RULE-17, RULE-18 | SCR-09 (jobs have no UI) | 4 |

Stateful entities and their transitions (who may trigger each, side effects): class, booking, waitlist entry, attendance mark, customer account, staff account, in `05-workflows.md`. Concurrency: the seat check, the write and any promotion are atomic per class (FR-27, FR-44, NFR-03, NFR-04).

## 4. Non-functional requirements
29 NFRs in `02-requirements.md`, each with a number and a verification method.

| Characteristic | NFRs | Key figures | Verified by |
|---|---|---|---|
| Performance | NFR-01, NFR-02 | API reads p95 < 500 ms, writes p95 < 800 ms at 50 virtual users on 2 vCPU/4 GB with 10× data; LCP ≤ 2.5 s, INP ≤ 200 ms, CLS ≤ 0.1 | G8 load test, Lighthouse |
| Functional correctness (concurrency, time) | NFR-03, NFR-04, NFR-06 | 20 simultaneous last-seat requests → 1 Confirmed, 50 runs; 200 mixed operations (incl. staff cancel, account closure, class cancellation and the cut-off job racing promotion) × 20 runs keep all invariants (incl. nothing Confirmed or Waiting on a Cancelled class, one terminal status per entry); cut-off judged on the committing transaction's server time; −1 s/0 s/+1 s at every boundary incl. DST 14 Mar and 7 Nov 2027 | Concurrency tests, unit tests |
| Reliability | NFR-05, NFR-07, NFR-08, NFR-09 | Double submit within 2 s = one change; RPO ≤ 24 h, RTO ≤ 2 h; ≥ 5 email retries over 24 h; waitlist closure ≤ 5 min after cut-off; missed jobs run ≤ 5 min after start-up | API/E2E tests, restore drill, integration tests |
| Security | NFR-10..NFR-14, NFR-24, NFR-26 | NIST SP 800-63B-4 passwords (15–64, blocklist ≥ 10,000, adaptive hash); secure cookies, CSRF, 60 min idle/12 h sessions; 5 failures/15 min per email and 30/15 min per IP; per customer 20 own bookings/60 min and 5 of one class/24 h, the same for waitlist joins (CR-3); authz-negative test per restricted cell; audit actor and time; HTTPS + HSTS ≥ 1 year off localhost; security programme and breach procedure in the runbook | Unit, API and security tests (G4/G9), release audit (G10), tabletop |
| Privacy | NFR-15..NFR-17, NFR-27..NFR-29 | No third-party origins, CSP self only, strictly necessary cookies; logs without PII, 30 days; erased data gone from backups ≤ 30 days; sample data on reserved ranges (0 exceptions); outbox 30 days; 100% of responses carry `X-Robots-Tag: noindex` until A4, robots.txt blocks nothing | E2E network check, log test, restore drill, CI scan, integration test, header test (AC-09.7) |
| Interaction capability (accessibility, learnability) | NFR-18, NFR-20 | WCAG 2.2 AA: 0 axe violations in every state, keyboard-only key journeys, SC 4.1.3, 2.5.8, reflow at 320 px; UAT tasks without help, schedule → confirmed booking ≤ 5 min | G7 + NVDA run by a tool (limits in NFR-18), UAT script |
| Compatibility | NFR-19 | Browsers and widths in §2.3 | Playwright browser projects |
| Flexibility | NFR-21 | One `docker compose up`, env vars only, no paid or external service | Deploy-prep rehearsal |
| Maintainability | NFR-22 | 0 module-boundary violations; backend line coverage ≥ 70% overall and ≥ 80% per service class; frontend statements and lines ≥ 70%, branches and functions ≥ 60%, ≥ 80% lines per store/service file (pack #1 gate contract) | G2, G3, G4 |
| Compliance | NFR-23 | Privacy notice linked on sign-up before an account exists and again before a password is set; legal pages marked draft until a lawyer reviews them; drafts written in slice 2 (US-40), re-checked at P13 | E2E in slice 2; legal compliance checklist re-check (P13) |
| Safety | NFR-25 | Not applicable: no physical equipment, no health or safety instructions beyond class descriptions | Stated |

### 4.1 Data retention
| Data | Kept | Then | Source |
|---|---|---|---|
| Active customer account | While used; a warning email 23 months after the last activity (email confirmation, sign-in, or a booking made for the account by anyone) | Closed 30 days after the warning unless there is activity first (identity erased) | FR-87, FR-88, FR-96, RULE-17 |
| Unconfirmed customer account | 7 days after the latest sign-up | Deleted | FR-89, ASSUMPTION-20 |
| Closed customer account | — | Name, email, phone and password erased at closure; past records kept without identity | FR-83, FR-84, RULE-18 |
| Bookings, waitlist entries, attendance marks (incl. their audit actor) | 24 calendar months after the class start, with identity | Anonymised by the first daily run after that moment; counts kept | FR-86, NFR-14 |
| Staff account after deactivation | Name only, kept on that staff member's classes (Q-09) | Email and password erased at deactivation | FR-77, ASSUMPTION-28 |
| Classes | No limit; they hold no customer data (Q-09) | — | Q-09 |
| Confirmation, reset and set-password links | Until used, superseded or expired (≤ 72 h) | Unusable; removed with the account | FR-12..14, FR-20, FR-74 |
| Sessions | 60 minutes idle or 12 hours | Ended | NFR-11 |
| Rate-limit counters (email address, IP address) | The limit window (≤ 1 hour). The limits on bookings and waitlist joins keep no counter: they count the records themselves (CR-3) | Discarded | NFR-12 |
| Email outbox entries | 30 days after sent, final failure or skipped (CR-3, part C) | Deleted | NFR-28, ASSUMPTION-33 |
| Application logs (user IDs only) | 30 days | Deleted | NFR-16 |
| Closure log (account IDs only) | While a backup older than the closure exists (≤ 30 days) | Deleted | NFR-17 |
| Database backups | Daily, ≤ 30 days | Deleted | NFR-07, NFR-17 |

## 5. Data requirements
Candidate entities for the architect's data model (P4); the architect decides names, keys and storage. PII classes: **contact** (identifies or reaches a person), **credential** (secret), **behavioural** (what a person did), **none**. No special-category data, no payment data, no children's data.

| Entity | Key attributes | PII | Volume (Q-03 yearly → 10× reference set, NFR-01) |
|---|---|---|---|
| Customer account | id; name; email (unique ignoring case); phone (optional); password hash; status; 18+ confirmed at; created at; email confirmed at; last sign-in at; last booking created at; inactivity warning sent at; deletion due date | contact, credential | ≤ 300 → 3,000 |
| Staff account | id; name; email (erased at deactivation); password hash; role (Admin, Teacher); status | contact, credential | 2 → 20 |
| Link token | account; purpose (confirm email, reset, set password, change email); token hash; created; expires; used or superseded at | credential (linked to an account) | transient |
| Session | id; account; created; last activity | linked to an account | transient |
| Class | id; title; description; start (instant, shown in studio time); duration; teacher (staff account); capacity; price (optional, USD); status; created/changed by and at | none (teacher name via staff account) | ~780 → 8,000 |
| Booking | id; class; customer (removed when anonymised); status; booked at; booked by (customer, staff or system); cancel-by time; promoted from entry (optional); cancelled at; cancelled by | behavioural | ~7,200 → 72,000 |
| Waitlist entry | id; class; customer (removed when anonymised); joined at; added by; status; ended at | behavioural | ~500 (estimate) → 5,000 |
| Attendance mark | booking; value (Attended, No-show); marked by; marked at; last changed by and at | behavioural | ≤ bookings of started classes |
| Email outbox entry | recipient address; template; references to the class/booking/account; status; attempts; next attempt; last error; sent at | contact | ~one per booking, cancellation, promotion and account event (order of 10,000 a year, estimate) |
| Closure log | account id; closed at | none (ID only) | ≤ accounts |

Data rules: one email address belongs to one account across customers and staff (FR-11, FR-76); every status change keeps actor and time (NFR-14); times are stored as instants and computed in studio time with the IANA America/New_York rules (NFR-06); the steady state under 24-month retention is about 15,000 identified bookings, well inside the 10× reference set.

## 6. External interfaces
| Interface | Requirement | Source |
|---|---|---|
| User interfaces | 17 screens (SCR-01..SCR-17): public and customer screens art-directed to the approved visual direction (A2), staff screens in a back-office shell; each with loading, empty, error and populated states | `06-screens.md`, NFR-18, ADR-013 |
| Email (outgoing only) | SMTP to a local test mailbox in the pilot; nothing reaches real addresses. 10 templates (`06-screens.md` email list), plain text and HTML, sender and footer per FR-94; links use the configured public base URL; retries per NFR-08; a real provider is an X-cost/X-provision decision at A4. No incoming email | FR-47..53, FR-85, FR-94, ASSUMPTION-14, ASSUMPTION-24 |
| Application API (browser ↔ server) | Style and contract designed at P4/P5 (contract-first). Needs: every endpoint enforces role and ownership on the server (NFR-13); another user's record answers as not found (FR-35); CSRF protection on state changes (NFR-11); repeated book/cancel/join/leave within 2 s changes state once (NFR-05); times carry their offset and the studio zone; refusal messages match the ACs | NFR-05, NFR-11, NFR-13, FR-35 |
| Operator configuration | Environment variables only: first admin email (FR-73), mail server, public base URL, database connection; studio name, address, phone and email (configuration or content, decided at P4). Secrets never committed; `.env.example` holds dummy values | NFR-21, FR-73 |
| Clock and time zone | Server clock synchronised by the host; IANA time-zone data for America/New_York | NFR-06 |
| Scheduled jobs | Waitlist closure within 5 min of each cut-off; daily run (anonymisation, inactivity warnings and closures, unconfirmed deletion); email retries; outbox and log clean-up; catch-up within 5 min after start-up | FR-45, FR-86..89, NFR-08, NFR-09, NFR-16, NFR-28 |
| Payments | None: payment at the studio | Proposal out of scope |
| Third-party services and scripts | None: no analytics, fonts, maps, chat or advertising; no other origin is contacted | NFR-15, ASSUMPTION-13 |
| Hardware | None | — |

## 7. Out of scope
From the approved proposal (A0) and the owner's decisions; any of these needs a change request.
- Online payments of any kind, refunds, fees or penalties (payment at the studio; Q-04, ASSUMPTION-12, ASSUMPTION-32).
- Children's classes and children's data (adults 18+ only).
- Gift cards, memberships, class passes, packages, discounts.
- Multi-week courses booked as one (Q-12); more than one seat per booking (Q-11).
- SMS, push, reminder emails, staff notification emails (Q-06); calendar invitations or .ics files.
- Marketing: newsletters, promotions, marketing consent (ASSUMPTION-17).
- Social login and a second factor (ASSUMPTION-02, ASSUMPTION-27).
- Draft or unpublished classes (ASSUMPTION-07); class types or catalogues (ASSUMPTION-05); overlap checks for rooms, teachers or customers (ASSUMPTION-10).
- Live seat-count push (ASSUMPTION-08).
- Staff creating customer accounts (Q-13), removing waitlist entries (ASSUMPTION-26), customer lists or exports (FR-90), reactivating deactivated staff (ASSUMPTION-28).
- Reporting dashboards beyond the roster and attendance; multiple locations; other languages or currencies (ASSUMPTION-11).
- Analytics, advertising and any non-essential cookie (ASSUMPTION-13).
- Native mobile apps; production hosting, domain and go-live (M6/A4); paid services or new external accounts; data migration.

## 8. Open items
**Blocking: none.** All questions Q-01..Q-13 are answered; no `blocking` question is open in `open-questions.md`.

Non-blocking items for A1:
| # | Item | Owner | When |
|---|---|---|---|
| 1 | Estimate: the three-point re-estimate per work package (`backlog.md`, "Re-estimate for A1") gives an expected **17.7 sessions** (E ± 2σ ≈ 15–20; summed-σ upper bound ≈ 26), against 14.6 (12–17, upper bound 21) at A0. Drivers: slice 4 (privacy self-service and retention) as its own package, and the Q-04/Q-07/Q-13 additions to slices 0–3. The Must share (87%) is the owner's decision together with this figure | Orchestrator raises in the A1 question | A1 |
| 2 | Every ASSUMPTION-nn is `open` until the owner confirms it at A1 | Owner | A1 |
| 3 | Stack and hosting (P3b, `docs/design/stack-decision.md`); slice 0 confirms NFR-22's figures (already copied from the pack's gate contract) against `stack.lock.yaml` | Architect | Slice 0 |
| 4 | Lawyer questions Q-L1..Q-L6 (`docs/legal/obligations.md`): block go-live (A4), not A1, because nothing goes live in the committed scope | Studio owner's lawyer | Before A4 |
| 5 | Legal pages: the privacy notice, terms of booking and accessibility statement are drafted in **slice 2** with US-40 (FR-91..FR-93), before sign-up is built (NFR-23). The legal pack's compliance checklist is copied to `docs/legal/compliance-checklist.md` at design (P4). P13 (documenting) only re-checks the drafts and the checklist against the built app | Factory (legal) | Slice 2; P4; P13 |
| 6 | PA-09 (local UAT environment) and PA-10 (owner time) remain ⚠️ | Orchestrator | UAT plan |

## 9. Traceability summary
QA owns the full matrix (`traceability.md`, from slice 0). Counts (after CR-3): 11 BR · 96 FR (87 Must, 9 Should) · 29 NFR · 20 RULE · 4 ROLE · 40 US (34 Must, 6 Should) · 200 AC · 17 SCR · 36 ASSUMPTION + 10 PA · 48 legal register rows.

**BR → FR** (every BR has at least one FR):
| BR | FRs |
|---|---|
| BR-01 Find classes and availability | FR-01..FR-06 |
| BR-02 Book and cancel self-service | FR-09..FR-11, FR-15, FR-19, FR-26, FR-33, FR-34, FR-37, FR-92 |
| BR-03 Never above capacity | FR-27, FR-28, FR-62 |
| BR-04 Fair automatic waitlist | FR-03, FR-40, FR-44, FR-61 |
| BR-05 Staff manage classes | FR-54, FR-55, FR-57..FR-59, FR-63, FR-64, FR-95 |
| BR-06 Rosters and attendance | FR-57, FR-67..FR-69 |
| BR-07 Staff help phone and late customers | FR-39, FR-71, FR-72 |
| BR-08 Privacy for US, EU, UK customers | FR-08, FR-16..FR-18, FR-20..FR-25, FR-35, FR-82..FR-84, FR-86..FR-91, FR-96 (+ NFR-10..NFR-17, NFR-23, NFR-24, NFR-26..NFR-29) |
| BR-09 WCAG 2.2 AA | FR-08, FR-93 (+ NFR-18) |
| BR-10 Staff-only back office, owner manages staff | FR-15, FR-73..FR-78, FR-81 |
| BR-11 Customers emailed about every change | FR-47..FR-51, FR-53, FR-85, FR-94 |

**Coverage:** every FR names ≥ 1 story (Stories column, `02-requirements.md`) · every story has ≥ 1 AC · every screen maps to ≥ 1 story and every story with UI to a screen (US-19, US-38, US-39 have none, with reasons, `06-screens.md`) · every role- or owner-restricted capability has an authorisation-negative AC (`03-roles-permissions.md`) · every applicable legal obligation maps to ≥ 1 FR/NFR (`docs/legal/obligations.md`, columns "Applies?" and "Maps to") · every Must story traces to an impact-map actor (`01-discovery.md`).

**Completeness checklist (requirements-method), 2026-12-21:**
- [x] No `blocking` question unanswered or unwaived
- [x] Every BR → ≥ 1 FR; every FR → ≥ 1 US; every US → ≥ 1 AC
- [x] Every role in the permission matrix; every cell decided
- [x] Every Must US with role- or owner-restricted data has an authorisation-negative AC (US-40 is public content: none needed); since A1 fix round 1 the Should stories US-13, US-14, US-34 and US-35 have one too
- [x] Every stateful entity has a workflow diagram
- [x] Every screen maps to ≥ 1 US; every US with UI maps to a screen (US-40 → SCR-10)
- [x] Every NFR has a number and a verification method (NFR-22's figures copied from the pack #1 gate contract; NFR-25 is stated N/A)
- [x] Every assumption has an ID and impact and is listed in the SRS (§2.6: PA-01..10, ASSUMPTION-01..36). This closes the item P2 left open
- [x] Every story passes INVEST; all are size S or M (≤ one agent session)
- [x] Product Goal has measurable outcomes (O1–O4); every Must story traces to an impact (US-40 → "Customer as data subject")
