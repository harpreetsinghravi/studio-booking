# Data model: Studio Booking

Standards: db-standards and factory `docs/architecture/database-architecture.md`; spring-expertise persistence.md. Architect, P4, 2026-12-21. PostgreSQL 18, Flyway. Decisions: ADR-001 (concurrency and invariants), ADR-003 (time), ADR-004 (accounts), ADR-005 (outbox), ADR-006 (closure and anonymisation).

Conventions used on every table:
- `id uuid` primary key, UUIDv7 assigned by Hibernate (`@UuidGenerator(style = VERSION_7)`). Never exposed sequentially.
- **Audit columns:** `created_at timestamptz not null default now()`, `updated_at timestamptz not null default now()`, `created_by uuid`, `updated_by uuid`, `version bigint not null default 0`. The JPA `@Version` is mapped as nullable `Long` (persistence.md §1). Actor ids have no FK; the nil UUID `00000000-0000-0000-0000-000000000000` means **system**, and NULL means none, or removed by anonymisation (ADR-006).
- **Business times** (`booked_at`, `cancelled_at`, `joined_at`, …) are the command's `Instant.now(clock)`, read after the class lock (ADR-003). Database `now()` fills audit columns only.
- Status columns are `text` with a CHECK listing every allowed value. Constraint names use `pk_ fk_ uq_ ck_ ix_ trg_`.

PII classes: **SECRET** (credential), **PII-contact** (identifies or reaches a person), **PII-behavioural** (what an identifiable person did; becomes non-personal once `customer_id` is NULL), **INTERNAL** (no personal data), **PUBLIC** (shown to anyone).

## ERD
```mermaid
erDiagram
    accounts ||--o{ account_tokens : "has (cascade)"
    accounts ||--o{ classes : "teaches (teacher_id)"
    accounts |o--o{ bookings : "holds (customer_id, set null)"
    accounts |o--o{ waitlist_entries : "waits (customer_id, set null)"
    classes ||--o{ bookings : "has"
    classes ||--o{ waitlist_entries : "has"
    waitlist_entries |o--o| bookings : "promoted into (promoted_from_entry_id)"
    bookings ||--o| attendance_marks : "marked"

    accounts {
        uuid id PK
        text role "CUSTOMER|TEACHER|ADMIN"
        text status
        varchar name
        text email UK "lower-case, null when deactivated"
        varchar phone
        text password_hash
        int session_epoch
    }
    account_tokens {
        uuid id PK
        uuid account_id FK
        text purpose
        bytea token_hash UK
        timestamptz expires_at
    }
    classes {
        uuid id PK
        uuid teacher_id FK
        timestamptz start_at
        smallint capacity
        smallint confirmed_count "trigger-maintained"
        int waiting_count "trigger-maintained"
        text status
        timestamptz waitlist_closed_at
    }
    bookings {
        uuid id PK
        uuid class_id FK
        uuid customer_id FK "null = anonymised"
        text status
        timestamptz cancel_by
        uuid promoted_from_entry_id FK
    }
    waitlist_entries {
        uuid id PK
        uuid class_id FK
        uuid customer_id FK "null = anonymised"
        bigint queue_no UK
        text status
    }
    attendance_marks {
        uuid id PK
        uuid booking_id FK,UK
        text value
    }
    email_outbox {
        uuid id PK
        text template
        text recipient_email
        jsonb payload
        text status
    }
    account_closures {
        uuid id PK
        uuid account_id UK "no FK: account is deleted"
        timestamptz closed_at
    }
    job_runs {
        uuid id PK
        text job_name UK
        timestamptz last_succeeded_due_at
    }
```
Cross-module foreign keys (documented per modular-design.md §2): `classes.teacher_id → accounts`, `bookings.customer_id → accounts`, `waitlist_entries.customer_id → accounts`, `bookings.class_id → classes`, `waitlist_entries.class_id → classes`. `account_tokens` has its FK inside its own module (`accounts`). Code never reads another module's tables; it goes through the owning module's API (`architecture.md` §3). The only exception is the database triggers in `R__booking_invariants.sql`, which update `classes` counters from `bookings` and `waitlist_entries` (ADR-001).

## Tables

### accounts (module `accounts`): customers and staff (ADR-004)
| Column | Type | Null | Constraint | PII | Notes |
|---|---|---|---|---|---|
| id | uuid | no | `pk_accounts` | INTERNAL | |
| role | text | no | `ck_accounts_role` in (`CUSTOMER`,`TEACHER`,`ADMIN`); `trg_accounts_role_kind` forbids changing between CUSTOMER and a staff role | INTERNAL | |
| status | text | no | `ck_accounts_status`: CUSTOMER → (`UNCONFIRMED`,`ACTIVE`); TEACHER/ADMIN → (`INVITED`,`ACTIVE`,`DEACTIVATED`) | INTERNAL | Warned = ACTIVE with `deletion_due_at` set |
| name | varchar(100) | no | `ck_accounts_name_length` `char_length(btrim(name)) between 1 and 100` | PII-contact | Kept for deactivated staff (FR-77) |
| email | text | yes | `uq_accounts_email` unique; `ck_accounts_email_lower` (email = lower(email)); `ck_accounts_email_length` ≤ 254; `ck_accounts_email_presence` (email is null) = (status = 'DEACTIVATED') | PII-contact | Unique across customers and staff (FR-11, FR-76). An Unconfirmed row gives way: a sign-up replaces its details; an invitation or a confirmed email change deletes it (ADR-004 point 9) |
| phone | varchar(20) | yes | `ck_accounts_phone` null or (role = 'CUSTOMER' and phone ~ `'^[0-9 +()-]{7,20}$'`) | PII-contact | Customers only, optional |
| password_hash | text | yes | `ck_accounts_password_presence`: null exactly when status in (`UNCONFIRMED`,`INVITED`,`DEACTIVATED`) | SECRET | Delegating encoder, bcrypt `{bcrypt}` prefix (template; NFR-10) |
| adult_confirmed_at | timestamptz | yes | `ck_accounts_adult` (role = 'CUSTOMER') = (adult_confirmed_at is not null) | PII-behavioural | Time of the 18+ confirmation. While Unconfirmed: the checkbox of the latest sign-up (FR-09, FR-11), and the 7 days of FR-89 count from it. Then the moment the holder set the password through the sign-up link (FR-12), equal to `email_confirmed_at` |
| email_confirmed_at | timestamptz | yes | `ck_accounts_confirmed` customers: (status = 'ACTIVE') = (email_confirmed_at is not null) | PII-behavioural | Activity (RULE-17) |
| last_sign_in_at | timestamptz | yes | | PII-behavioural | Activity (RULE-17) |
| last_booking_at | timestamptz | yes | | PII-behavioural | Latest booking created for the account by anyone (RULE-17, ASSUMPTION-36) |
| inactivity_warned_at | timestamptz | yes | `ck_accounts_warning_pair` (inactivity_warned_at is null) = (deletion_due_at is null) | PII-behavioural | FR-87 |
| deletion_due_at | timestamptz | yes | see above | PII-behavioural | warned_at + 30 calendar days (ADR-003) |
| session_epoch | integer | no | default 0; `ck_accounts_session_epoch` ≥ 0 | INTERNAL | Increment = end all sessions (ADR-004) |
| deactivated_at | timestamptz | yes | `ck_accounts_deactivated` (status = 'DEACTIVATED') = (deactivated_at is not null) | INTERNAL | |
| created_at, updated_at, created_by, updated_by, version | audit | | | INTERNAL | `created_at` of a customer = first sign-up |

### account_tokens (module `accounts`): single-use emailed links (ADR-004)
| Column | Type | Null | Constraint | PII | Notes |
|---|---|---|---|---|---|
| id | uuid | no | `pk_account_tokens` | INTERNAL | |
| account_id | uuid | no | `fk_account_tokens_account_id` → accounts(id) **on delete cascade** | INTERNAL | Removed with the account |
| purpose | text | no | `ck_account_tokens_purpose` in (`CONFIRM_EMAIL`,`RESET_PASSWORD`,`SET_PASSWORD`,`CHANGE_EMAIL`) | INTERNAL | |
| token_hash | bytea | no | `uq_account_tokens_token_hash`; `ck_account_tokens_hash_length` octet_length = 32 | SECRET | SHA-256 of the 32-byte token; the token itself is never stored |
| new_email | text | yes | `ck_account_tokens_new_email` (purpose = 'CHANGE_EMAIL') = (new_email is not null); lower-case; ≤ 254 | PII-contact | FR-24 (Should) |
| expires_at | timestamptz | no | `ck_account_tokens_expiry` expires_at > created_at | INTERNAL | 24 h / 60 min / 72 h / 24 h, elapsed |
| consumed_at | timestamptz | yes | `ck_account_tokens_single_end` not (consumed_at is not null and superseded_at is not null) | INTERNAL | |
| superseded_at | timestamptz | yes | see above | INTERNAL | Set when a newer token of the same purpose is issued (FR-14, ASSUMPTION-21); on `CHANGE_EMAIL` also when a password is set or changed (FR-21, FR-25) |
| audit columns | | | | INTERNAL | |

### classes (module `classes`; counters maintained by booking triggers)
| Column | Type | Null | Constraint | PII | Notes |
|---|---|---|---|---|---|
| id | uuid | no | `pk_classes` | PUBLIC | In public URLs |
| title | varchar(80) | no | `ck_classes_title_length` 3–80 (trimmed) | PUBLIC | |
| description | varchar(1000) | no | `ck_classes_description_length` 10–1000 | PUBLIC | Plain text; rendered escaped |
| start_at | timestamptz | no | | PUBLIC | Validated by `StudioTime.resolveClassStart` (FR-95), 5-minute steps, later than now (app; CHECK can't use a non-immutable time function) |
| duration_minutes | smallint | no | `ck_classes_duration` between 30 and 480 and duration_minutes % 15 = 0 | PUBLIC | End = start + duration (elapsed) |
| teacher_id | uuid | no | `fk_classes_teacher_id` → accounts(id) **on delete restrict** | INTERNAL | Must be Active staff at write (app, FR-56); staff rows are never deleted |
| capacity | smallint | no | `ck_classes_capacity` between 1 and 30 | PUBLIC | |
| price_usd | numeric(5,2) | yes | `ck_classes_price` between 0.00 and 999.99 | PUBLIC | Informational, "paid at the studio" |
| status | text | no | `ck_classes_status` in (`SCHEDULED`,`CANCELLED`); `ck_classes_cancelled_empty` status <> 'CANCELLED' or (confirmed_count = 0 and waiting_count = 0) | PUBLIC | "Started" is derived (start_at ≤ now) |
| cancelled_at | timestamptz | yes | `ck_classes_cancelled_pair` (status = 'CANCELLED') = (cancelled_at is not null) | INTERNAL | |
| cancelled_by | uuid | yes | | INTERNAL | Staff id (NFR-14) |
| confirmed_count | smallint | no | default 0; `ck_classes_confirmed_within_capacity` confirmed_count between 0 and capacity | PUBLIC | **Trigger-maintained**; JPA read-only (ADR-001) |
| waiting_count | integer | no | default 0; `ck_classes_waiting_nonneg` ≥ 0 | PUBLIC | Trigger-maintained |
| has_history | boolean | no | default false | INTERNAL | Set by trigger on the first booking or entry; FR-65/66 |
| waitlist_closed_at | timestamptz | yes | | INTERNAL | Set by the cut-off job or class cancellation; stops promotion and joins. Cleared when the start changes: a moved class takes a waitlist again (ADR-001 §6) |
| identity_retained_until | timestamptz | no | | INTERNAL | start + 24 calendar months (ADR-003); recomputed on a start change |
| identity_removed_at | timestamptz | yes | | INTERNAL | Set by the daily run (FR-86) |
| audit columns | | | | INTERNAL | `version` changes only for detail edits; trigger updates don't touch it |

### bookings (module `booking`)
| Column | Type | Null | Constraint | PII | Notes |
|---|---|---|---|---|---|
| id | uuid | no | `pk_bookings` | INTERNAL | Customer-visible id (only through `/me`) |
| class_id | uuid | no | `fk_bookings_class_id` → classes(id) **on delete restrict** | INTERNAL | |
| customer_id | uuid | yes | `fk_bookings_customer_id` → accounts(id) **on delete set null** | PII-behavioural (link) | NULL = anonymised (ADR-006); never NULL on insert (trigger) |
| status | text | no | `ck_bookings_status` in (`CONFIRMED`,`CANCELLED_BY_CUSTOMER`,`CANCELLED_BY_STAFF`,`CANCELLED_BY_STUDIO`); `trg_bookings_guard` (insert only CONFIRMED; no change out of a terminal status; class_id immutable; customer_id may only change to NULL) | PII-behavioural | |
| source | text | no | `ck_bookings_source` in (`SELF`,`STAFF`,`PROMOTION`); `ck_bookings_promotion_pair` (source = 'PROMOTION') = (promoted_from_entry_id is not null) | INTERNAL | "Booked by" kind, kept after anonymisation |
| promoted_from_entry_id | uuid | yes | `fk_bookings_promoted_from_entry_id` → waitlist_entries(id) on delete restrict; `uq_bookings_promoted_from_entry_id` | INTERNAL | FR-44; added in slice 3 migration |
| booked_at | timestamptz | no | | PII-behavioural | Command time (ADR-003) |
| cancel_by | timestamptz | no | — (computed by `StudioTime`, ADR-003; a CHECK would duplicate the rule and could not see the class start) | PII-behavioural | start − 24 h, or the cut-off for late promotions (FR-36, RULE-09); fixed at insert, never recomputed |
| cancelled_at | timestamptz | yes | `ck_bookings_cancelled_pair` (status = 'CONFIRMED') = (cancelled_at is null) | PII-behavioural | |
| cancelled_by | uuid | yes | | PII-behavioural (when the customer) | Actor; nulled with anonymisation if it was the customer |
| audit columns | | | | INTERNAL | `created_by` = customer, staff or system; nulled if it was the customer |

### waitlist_entries (module `booking`)
| Column | Type | Null | Constraint | PII | Notes |
|---|---|---|---|---|---|
| id | uuid | no | `pk_waitlist_entries` | INTERNAL | |
| class_id | uuid | no | `fk_waitlist_entries_class_id` → classes(id) **on delete restrict** | INTERNAL | |
| customer_id | uuid | yes | `fk_waitlist_entries_customer_id` → accounts(id) **on delete set null** | PII-behavioural (link) | NULL = anonymised |
| queue_no | bigint | no | default `nextval('waitlist_queue_no_seq')`; `uq_waitlist_entries_queue_no` | INTERNAL | Join order (ADR-001 §5). Position = rank among WAITING by queue_no |
| status | text | no | `ck_waitlist_entries_status` in (`WAITING`,`PROMOTED`,`LEFT`,`NOT_PROMOTED`,`CANCELLED_BY_STUDIO`); `trg_waitlist_entries_guard` (insert only WAITING; terminal set once; class_id immutable; customer_id only to NULL) | PII-behavioural | |
| source | text | no | `ck_waitlist_entries_source` in (`SELF`,`STAFF`) | INTERNAL | |
| joined_at | timestamptz | no | | PII-behavioural | |
| ended_at | timestamptz | yes | `ck_waitlist_entries_ended_pair` (status = 'WAITING') = (ended_at is null) | PII-behavioural | |
| ended_by | uuid | yes | | PII-behavioural (when the customer) | Customer, staff (class cancel) or system |
| audit columns | | | | INTERNAL | |

### attendance_marks (module `booking`)
| Column | Type | Null | Constraint | PII | Notes |
|---|---|---|---|---|---|
| id | uuid | no | `pk_attendance_marks` | INTERNAL | |
| booking_id | uuid | no | `fk_attendance_marks_booking_id` → bookings(id) **on delete restrict**; `uq_attendance_marks_booking_id` | INTERNAL | Identity via the booking only |
| value | text | no | `ck_attendance_marks_value` in (`ATTENDED`,`NO_SHOW`) | PII-behavioural | No row = Unmarked |
| first_marked_at | timestamptz | no | | INTERNAL | NFR-14 "marked at" |
| first_marked_by | uuid | no | | INTERNAL | Staff id |
| audit columns | | | | INTERNAL | `updated_at`/`updated_by` = last changed (NFR-14) |

Only Confirmed bookings of started classes can be marked, within the window (app rule, RULE-12, checked under a `FOR UPDATE` lock on the booking row).

### email_outbox (module `notifications`, ADR-005)
| Column | Type | Null | Constraint | PII | Notes |
|---|---|---|---|---|---|
| id | uuid | no | `pk_email_outbox` | INTERNAL | Logged instead of the address |
| template | text | no | `ck_email_outbox_template` in (`CONFIRM_EMAIL`,`RESET_PASSWORD`,`SET_PASSWORD`,`BOOKING_CONFIRMED`,`SEAT_PROMOTED`,`BOOKING_CANCELLED`,`WAITLIST_CLOSED`,`CLASS_CANCELLED`,`DELETION_WARNING`,`ACCOUNT_CLOSED`) | INTERNAL | 10 templates (`06-screens.md`) |
| recipient_email | text | no | ≤ 254 | PII-contact | Kept 30 days (NFR-28) |
| payload | jsonb | no | `ck_email_outbox_payload_object` jsonb_typeof = 'object' | PII-contact | Snapshot: name, class title/start, cancel-by, link URL; no passwords |
| status | text | no | `ck_email_outbox_status` in (`PENDING`,`SENT`,`FAILED`,`SKIPPED`) | INTERNAL | `SKIPPED`: no longer true before it was sent, so never sent; not a failure (ADR-005 §2) |
| attempts | smallint | no | default 0; between 0 and 7 | INTERNAL | |
| next_attempt_at | timestamptz | no | | INTERNAL | |
| claimed_until | timestamptz | yes | | INTERNAL | Crash-safe claim |
| last_error | varchar(200) | yes | | INTERNAL | Exception class or SMTP code, or why it was skipped; never the address |
| sent_at | timestamptz | yes | | INTERNAL | |
| finished_at | timestamptz | yes | `ck_email_outbox_finished` (status in ('SENT','FAILED','SKIPPED')) = (finished_at is not null) | INTERNAL | Retention clock |
| audit columns | | | | INTERNAL | |

### account_closures (module `privacy`, ADR-006): write-ahead source of the closure log
| Column | Type | Null | Constraint | PII | Notes |
|---|---|---|---|---|---|
| id | uuid | no | `pk_account_closures` | INTERNAL | |
| account_id | uuid | no | `uq_account_closures_account_id`; **no FK** (the account row is deleted) | INTERNAL (pseudonymous id only) | |
| closed_at | timestamptz | no | | INTERNAL | |
| reason | text | no | `ck_account_closures_reason` in (`CUSTOMER`,`INACTIVITY`) | INTERNAL | |
| exported_at | timestamptz | yes | | INTERNAL | Appended to `closures.jsonl` |
| audit columns | | | | INTERNAL | |

### job_runs (module `common.jobs`, ADR-002)
| Column | Type | Null | Constraint | PII | Notes |
|---|---|---|---|---|---|
| id | uuid | no | `pk_job_runs` | INTERNAL | |
| job_name | text | no | `uq_job_runs_job_name`; `ck_job_runs_job_name` in (`waitlist-closure`,`email-sender`,`daily-run`) | INTERNAL | |
| last_started_at | timestamptz | yes | | INTERNAL | |
| last_succeeded_at | timestamptz | yes | | INTERNAL | |
| last_succeeded_due_at | timestamptz | yes | | INTERNAL | Slot served (daily run catch-up) |
| last_failed_at | timestamptz | yes | | INTERNAL | |
| last_error | varchar(200) | yes | | INTERNAL | No PII |
| audit columns | | | | INTERNAL | |

**Not tables:** HTTP sessions (servlet container memory, ADR-004); abuse-limit counters (API memory, ADR-007); the closure log file (`closure-log` volume, ADR-006); application logs (log files, `architecture.md` §8).

## Indexes (each names the query it serves)
| Index | Columns | Query |
|---|---|---|
| `uq_accounts_email` | (email) | Sign-in, sign-up and invite duplicate check, reset lookup: `where email = lower(:email)` |
| `ix_accounts_role_status_name` | (role, status, name, id) | Staff list `where role in ('TEACHER','ADMIN') order by name, id` (paged); teacher picker `role in (...) and status = 'ACTIVE'`; RULE-20 `role = 'ADMIN' and status = 'ACTIVE' for update` |
| `ix_accounts_customer_name_trgm` | GIN (lower(name) gin_trgm_ops) where role = 'CUSTOMER' | FR-71 customer search `lower(name) like %q%` (q ≥ 3 chars), limit 10 |
| `ix_accounts_customer_email_trgm` | GIN (email gin_trgm_ops) where role = 'CUSTOMER' | FR-71 search on email |
| `ix_account_tokens_account_purpose` | (account_id, purpose) | FK; supersede open tokens `where account_id = ? and purpose = ? and consumed_at is null and superseded_at is null` |
| `uq_account_tokens_token_hash` | (token_hash) | Link check and use `where token_hash = sha256(:token)` |
| `ix_classes_start_at` | (start_at, id) | Public schedule `where start_at > :now order by start_at, id` (paged); staff list `where start_at >= :recentFrom order by start_at` |
| `ix_classes_teacher_id_start_at` | (teacher_id, start_at) | FK; FR-78 `count(*) where teacher_id = ? and status = 'SCHEDULED' and start_at > :now` |
| `ix_classes_waitlist_open` | (start_at) where waitlist_closed_at is null | Cut-off job `where waitlist_closed_at is null and start_at <= :now + 2h` |
| `ix_classes_identity_due` | (identity_retained_until) where identity_removed_at is null | Daily anonymisation `where identity_retained_until < :runAt and identity_removed_at is null` |
| `ix_bookings_class_id_status` | (class_id, status) | FK; roster `where class_id = ? and status = 'CONFIRMED'` (a cancelled class: `'CANCELLED_BY_STUDIO'`); class cancel bulk update |
| `uq_bookings_class_customer_confirmed` | (class_id, customer_id) where status = 'CONFIRMED' | RULE-02 enforcement; "my state for this class" lookup |
| `ix_bookings_customer_id` | (customer_id) | FK (on delete set null); My bookings; data export; closure; anonymisation by customer; the booking limit (ADR-007 point 5) |
| `uq_bookings_promoted_from_entry_id` | (promoted_from_entry_id) where promoted_from_entry_id is not null | FK; one booking per promoted entry |
| `ix_waitlist_entries_class_status_queue` | (class_id, status, queue_no) | FK; earliest Waiting `where class_id = ? and status = 'WAITING' order by queue_no limit 1`; positions; roster waitlist page; bulk close at cut-off |
| `uq_waitlist_entries_class_customer_waiting` | (class_id, customer_id) where status = 'WAITING' | RULE-02 enforcement; "my state for this class" |
| `ix_waitlist_entries_customer_id` | (customer_id) | FK (on delete set null); My bookings; data export; closure; the limit on joins (ADR-007 point 5) |
| `uq_waitlist_entries_queue_no` | (queue_no) | Uniqueness of join order |
| `uq_attendance_marks_booking_id` | (booking_id) | FK; roster join; upsert of a mark |
| `ix_email_outbox_due` | (next_attempt_at) where status = 'PENDING' | Sender claim `where status = 'PENDING' and next_attempt_at <= :now and (claimed_until is null or claimed_until < :now) order by next_attempt_at limit 20 for update skip locked` |
| `ix_email_outbox_finished_at` | (finished_at) where finished_at is not null | Daily purge `where finished_at < :runAt - 30 days` |
| `uq_account_closures_account_id` | (account_id) | Idempotent closure record; replay lookup |
| `uq_job_runs_job_name` | (job_name) | Job lock row `where job_name = ? for update skip locked` |

**Deliberately not indexed:** the daily scans for inactivity (`greatest(email_confirmed_at, last_sign_in_at, last_booking_at)`) and unconfirmed deletion over `accounts` (≤ 3,000 rows in the 10× set, once a day); the token purge (hundreds of rows); `account_closures.exported_at` (≤ accounts closed in 30 days). Revisit if G8 shows a daily-run step above 1 s.

## Database-enforced rules (ADR-001, ADR-004)
Defined in repeatable migrations so they can be read in one place:
- `R__accounts_guards.sql`: `trg_accounts_role_kind` (BEFORE UPDATE OF role) raises if `(OLD.role = 'CUSTOMER') <> (NEW.role = 'CUSTOMER')`.
- `R__booking_invariants.sql`:
  - `trg_bookings_guard` (BEFORE INSERT OR UPDATE): insert must be `CONFIRMED` with a non-null customer; updates may change status only from `CONFIRMED`; `class_id` immutable; `customer_id` may only become NULL.
  - `trg_bookings_no_waiting` (BEFORE INSERT): refuses if a `WAITING` entry exists for the same class and customer.
  - `trg_bookings_counts` (AFTER INSERT OR UPDATE OF status): `confirmed_count ± 1` and `has_history = true` on the class row. Together with `ck_classes_confirmed_within_capacity` and `ck_classes_cancelled_empty` this makes overbooking and "Confirmed on a Cancelled class" impossible.
  - `trg_waitlist_entries_guard`, `trg_waitlist_entries_no_confirmed`, `trg_waitlist_entries_counts`: the same for entries and `waiting_count`.
  - Each trigger raises with a distinct `SQLSTATE` in class `SB` (e.g. `SB001` terminal status). The API maps these to 500 plus an ERROR log, because they mean the application's own checks failed. Unique and check violations of named constraints map to their problem types (`already-booked`, `already-waiting`, `class-full`) as a last line of defence.

## Migrations plan
Location `backend/src/main/resources/db/migration/`, names `V<yyyyMMddHHmm>__<description>.sql`, forward-only, one concern each, immutable once merged. Repeatable `R__*.sql` for functions and triggers (`CREATE OR REPLACE`, re-run by Flyway when the checksum changes). Exact timestamps are fixed when each slice is built; the order below is binding.

| Slice | Migration | Content |
|---|---|---|
| 0 | `V202612200900__enable_pg_trgm.sql` | From the template, unchanged |
| 0 | `V…__create_accounts.sql` | Replaces the template's `V202612200910__create_users.sql` (and `user_roles`) **in the same slice-0 change, before anything is merged or any database exists**, so no expand/contract is needed. Table, constraints and indexes as above |
| 0 | `V…__create_account_tokens.sql` | |
| 0 | `V…__create_email_outbox.sql` | Needed for invite and reset emails |
| 0 | `V…__create_job_runs.sql` | Seeds the three job rows |
| 0 | `R__accounts_guards.sql` | Role-kind trigger |
| 1 | `V…__create_classes.sql` | Including the counter and history columns (zero until slice 2) |
| 2 | `V…__unconfirmed_accounts_have_no_password.sql` | `ck_accounts_password_presence` made exact (CR-2); clears the password of unconfirmed test accounts. X-db-destructive |
| 2 | `V…__create_bookings.sql` | Without `promoted_from_entry_id` (waitlist not built yet) |
| 2 | `R__booking_invariants.sql` (v1) | Booking guard and counter triggers |
| 3 | `V…__create_waitlist_entries.sql` | Plus `waitlist_queue_no_seq` |
| 3 | `V…__add_bookings_promoted_from_entry.sql` | Additive: nullable column, FK, unique index, `ck_bookings_promotion_pair` (existing rows have `source <> 'PROMOTION'`, so the check holds) |
| 3 | `V202612251020__add_email_outbox_skipped_status.sql` | `SKIPPED` in both outbox checks; they only widen, no row changes. In force only with its own X-db-destructive approval (2026-12-26) |
| 3 | `V…__create_attendance_marks.sql` | |
| 3 | `R__booking_invariants.sql` (v2) | Adds the waitlist triggers and both cross-table "never booked and waiting" triggers |
| 4 | `V…__create_account_closures.sql` | |

- **Seed data:** fictional only (NFR-27). Ana Ruiz, Ben Okafor, Cara Li, Dan Weiss, Eve Novak, Olu Adeyemi and Mira Chen at `example.com`, phones 555-0100..0199, and the two shared classes from `04-user-stories.md`. They live in `db/seed-local/` and are loaded only by the `local` profile (`spring.flyway.locations` adds it). Tests build their own data. The 10× load-test set (NFR-01) is generated by a script under `perf/`, never by migrations.
- **Destructive changes:** one, `V…__unconfirmed_accounts_have_no_password.sql` (CR-2, only with the owner's X-db-destructive approval). It runs in one step, without expand and contract, because only local test databases exist. Any later DROP or data-losing ALTER needs the human `X-db-destructive` approval and expand → migrate → contract (db-standards).

## Retention and deletion
| Data | Where | Kept | Deleted or anonymised by | Source |
|---|---|---|---|---|
| Customer identity (name, email, phone, password hash) | `accounts` | While the account exists | Account closure: row deleted (FR-84, ADR-006); inactivity closure 30 days after warning (FR-88); unconfirmed 7 days after the latest sign-up (FR-89), or at once when its address goes to a staff member or a confirmed email change (FR-24, FR-73, FR-76) | RULE-17..19 |
| Bookings, waitlist entries, attendance marks with identity | `bookings`, `waitlist_entries`, `attendance_marks` | 24 calendar months after class start | Daily run: `customer_id = NULL` and customer actor ids nulled; counts kept (FR-86) | RULE-17 |
| The same at account closure | as above | — | Anonymised in the closure transaction (FR-84) | RULE-18 |
| Staff email and password | `accounts` | Until deactivation | Nulled at deactivation; name kept (FR-77) | Q-09 |
| Link tokens | `account_tokens` | Until used, superseded or expired; row kept 30 days after expiry for "already used / expired" messages | Daily run purge; cascade with the account | ASSUMPTION-21 |
| Email outbox | `email_outbox` | 30 days after sent, finally failed or skipped (`finished_at`) | Daily run (NFR-28) | ASSUMPTION-33 |
| Closure records | `account_closures` + `closures.jsonl` | 30 days (oldest backup) | Daily run prune (NFR-17) | ADR-006 |
| Sessions | API memory | 60 min idle / 12 h | Container, epoch filter (NFR-11) | ADR-004 |
| Abuse counters | API memory (hashed keys) | ≤ 1 h | Eviction (NFR-12) | ADR-007 |
| Classes, job runs | `classes`, `job_runs` | No limit (no customer data) | — | Q-09 |
| Application logs | Log volume | 30 days | Daily log rolling, `max-history: 30` (NFR-16) | `architecture.md` §8 |
| Backups | Operator's backup directory | ≤ 30 days | Operator runbook (NFR-07, NFR-17) | — |
| Captured emails (copies of every outbox email: names, emails, class details, link tokens) | Mailpit store in the `mailpit` container (pilot only) | ≤ 30 days, and never longer than the container runs | Mailpit's own pruning: `MP_MAX_AGE=30d` (deletes messages older than 30 days) and `MP_MAX_MESSAGES=500` (keeps the newest 500; the documented default, set explicitly). No `MP_DATABASE` is set, so the store is Mailpit's temporary database, deleted when Mailpit exits. Set in compose in slice 0 (dev-plan §4, 0a). ⚠️ How often Mailpit prunes is not documented; the daily run cannot reach this store. If a gate or E2E run needs more than 500 messages in one stack, raise `MP_MAX_MESSAGES` for that stack only: the count cap can only shorten retention, never lengthen it | L-32 (30 days); Mailpit runtime options https://mailpit.axllent.org/docs/configuration/runtime-options/ and email storage https://mailpit.axllent.org/docs/configuration/email-storage/ (both accessed 2026-12-21) |
