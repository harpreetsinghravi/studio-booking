# ADR-006: Account closure deletes the account row; anonymised records keep a null customer; a closure log outside the database survives restores

- **Status:** accepted
- **Date:** 2026-12-21
- **Requirements:** FR-83..FR-89, FR-96; RULE-17, RULE-18; NFR-07, NFR-14, NFR-17; SRS §4.1 retention table

## Context
- Closure (by the customer, or for inactivity) cancels future bookings, sets entries to Left with promotion running, erases name, email, phone and password at once, ends sessions, and keeps past bookings and attendance "without any link to a person" (FR-83, FR-84). A new account with the same email must be possible (AC-37.3).
- After 24 months, bookings, entries and marks lose their identity, but counts stay (FR-86). Unconfirmed accounts are deleted after 7 days (FR-89).
- Audit actor columns hold account ids (NFR-14) and are anonymised with the records (SRS §4.1).
- NFR-17: erased data is gone from backups within 30 days (backup retention ≤ 30 days), and a restore re-applies closures recorded after the backup, from a log that holds account ids only. A log *inside* the database would be rolled back by the restore it is meant to correct.

## Decision
1. **"Anonymised" means `customer_id IS NULL`** on `bookings` and `waitlist_entries`. Attendance marks hang off bookings and carry no customer column. Actor columns (`created_by`, `updated_by`, `cancelled_by`, `ended_by`) that equal the customer's id are set to NULL in the same statement. Staff and system actors stay. The system actor is the nil UUID `00000000-0000-0000-0000-000000000000`, and NULL means "removed".
2. **Closure = the `privacy` module's `AccountClosure.close(customerId, reason, now)`:**
   - Lock order per ADR-001: pre-query the classes of the customer's future Confirmed bookings and Waiting entries, lock those classes in id order, lock the account row `FOR UPDATE`, and re-check the set (retry if it changed).
   - Then: cancel each future Confirmed booking (`CANCELLED_BY_CUSTOMER`, any cancel-by time) and set each Waiting entry to `LEFT`, with promotion per class (FR-44). Enqueue the account-closed email to the address held now, with no per-booking cancellation emails (FR-49 exception).
   - Then anonymise *all* the customer's rows (past included) as in (1), insert `account_closures (account_id, closed_at, reason)`, and `DELETE FROM accounts`. Tokens cascade. Sessions die at the next request because the account is gone (ADR-004).
   - Inactivity closure (FR-88) calls the same method with `reason = INACTIVITY` and no password step.
3. **FK behaviour:** `bookings.customer_id` and `waitlist_entries.customer_id` reference `accounts` with `ON DELETE SET NULL` as a second safety net. Step (2) already nulls them explicitly so the actor columns are handled too. `classes.teacher_id` is `ON DELETE RESTRICT`: staff are never deleted, only deactivated (FR-77).
4. **Off-database closure log.** After commit, an `AFTER_COMMIT` listener appends `{"accountId":"…","closedAt":"…"}` as one JSON line to `${APP_CLOSURE_LOG_DIR}/closures.jsonl` and fsyncs. That directory is a dedicated Docker volume (`closure-log`), separate from `db-data`, and the database backup never contains it. `account_closures.exported_at` records the append. At start-up and in the daily run, unexported rows are appended again, which covers a crash between commit and append. The daily run prunes log lines and `account_closures` rows older than 30 days (the oldest backup).
5. **Restore re-application:** after a restore, the operator runs the API once with `APP_REPLAY_CLOSURES=true`. For each logged id that still exists in the restored database, the closure is re-applied without the account-closed email (already sent) and with normal promotion side effects. The operator runbook (deploy-prep) and the NFR-17 restore drill prove it.
6. **Unconfirmed deletion (FR-89)** is a plain delete, as is removing one whose address goes to a staff member or a confirmed email change (ADR-004 point 9). Such accounts can't book (RULE-19), so they have nothing to anonymise. Not logged: a restore that resurrects one is deleted again by the next daily run.

## Consequences
- Positive: no zombie rows holding nothing; "erased" is visibly and testably absent; email uniqueness frees up at once (AC-37.3).
- Positive: anonymisation after 24 months and closure use one mechanism (`customer_id = NULL`), so rosters show "Former customer" in both cases (AC-37.2).
- Negative: an account id appears in the closure log for ≤ 30 days. It is pseudonymous and holds no other data (NFR-17 allows it).
- Negative: re-application after a restore is an operator step. It is documented and drilled, and the API refuses to start replay mode without the log directory present.
- Neutral: data download (FR-82) can't run after closure. The customer is told to download first (ux copy).

## Alternatives considered
- **Keep a `CLOSED` row with nulled PII:** a permanent identifier row with no purpose, and the CHECK constraints get more complex. Rejected.
- **Closure log as a table only:** wiped by the restore it should correct (NFR-17). Rejected as the only copy, kept as the write-ahead source.
- **Encrypt PII per customer and delete the key at closure (crypto-shredding):** strong for backups, but key management is new technology and overkill when backup retention is already ≤ 30 days. Rejected.
