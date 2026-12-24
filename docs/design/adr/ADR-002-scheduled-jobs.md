# ADR-002: Scheduled jobs in the API process, with a run log for catch-up

- **Status:** accepted
- **Date:** 2026-12-21
- **Requirements:** FR-45, FR-50, FR-86..FR-89, FR-96, NFR-08, NFR-09, NFR-16, NFR-17, NFR-28; RULE-08, RULE-17, RULE-19

## Context
- Jobs needed: waitlist closure within 5 minutes of each cut-off (FR-45, NFR-09); one daily run for anonymisation after 24 months, inactivity warnings and closures, and deletion of unconfirmed accounts (FR-86..FR-89); email sending with retries (NFR-08); clean-up of the outbox, old link tokens and the closure log (NFR-28, NFR-17). After downtime, missed jobs must run within 5 minutes of start-up (NFR-09).
- One API container on the owner's Mac; later one VPS (stack decision). Nothing outside the pack (HC-2).
- The template enables virtual threads. With them, Spring uses `SimpleAsyncTaskScheduler`. It runs every fixed-delay task on its single scheduler thread and starts a new thread for each cron or fixed-rate run (Spring Framework reference, "Task Execution and Scheduling", https://docs.spring.io/spring-framework/reference/integration/scheduling.html, accessed 2026-12-21). So fixed-delay jobs would queue behind each other, while cron and fixed-rate runs can overlap with themselves.

## Decision
We will run all jobs in the API with Spring's `@Scheduled` (`@EnableScheduling` in `config`), switched by `app.jobs.enabled` (true by default, false in tests that call the job methods directly with a fixed `Clock`).

| Job | Module | Trigger | Work, each unit in its own short transaction |
|---|---|---|---|
| `waitlist-closure` | booking | `fixedRate` 60 s, initial delay 0 | Classes with `waitlist_closed_at IS NULL` and `start_at − 2 h ≤ now`. For each: class lock, re-check with a fresh `now`, set Waiting entries to Not promoted, set `waitlist_closed_at`, queue the "No seat came free" emails (ADR-001) |
| `email-sender` | notifications | `fixedRate` 15 s | Claim due outbox rows with `FOR UPDATE SKIP LOCKED`, send each, record the result (ADR-005) |
| `daily-run` | privacy | cron `0 0 3 * * *`, `zone = "America/New_York"`, plus a start-up check | Steps in order, each idempotent and batched 100 rows per transaction: (1) anonymise classes past `identity_retained_until` (FR-86); (2) clear warnings that activity has made stale (FR-96 backstop); (3) close accounts past `deletion_due_at` with no activity since the warning (FR-88, via the closure command); (4) warn accounts 23 months after their last activity (FR-87); (5) delete Unconfirmed accounts 7 days after their latest sign-up (`adult_confirmed_at`, FR-89, CR-2); (6) delete outbox rows 30 days after sent or failed (NFR-28); (7) delete link tokens 30 days after expiry; (8) export closure-log rows and prune entries older than 30 days (ADR-006) |

- **No overlap:** each job method is guarded by an `AtomicBoolean`, so a run that is still going makes the next trigger skip. The daily run also takes its `job_runs` row with `SELECT … FOR UPDATE SKIP LOCKED`, so even a second instance could not run it twice.
- **Catch-up (NFR-09):** `waitlist-closure` and `email-sender` start at boot and pick up everything overdue on their first run. For `daily-run`, an `ApplicationReadyEvent` listener compares `job_runs.last_succeeded_due_at` with the latest 03:00 studio time at or before now. If that slot was missed, it starts the run within 60 s. A run records the slot it served, so a late run still applies "first daily run after that moment" correctly: the rules compare against the run's own time.
- **Why 03:00:** 03:00 studio time occurs exactly once on both 2027 DST change days (the skipped hour is 02:00–02:59 on 14 Mar; the repeated hour is 01:00–01:59 on 7 Nov). Correctness does not depend on how Spring's cron handles DST ⚠️ (not documented on the reference page), because the start-up and slot logic compare instants.
- **Observability without PII:** each run logs the job name, slot, counts per step, duration and outcome (IDs only, NFR-16) and updates `job_runs`. The operator runbook gets a "job health" check: `last_succeeded_at` older than 26 h, or a waitlist-closure lag of more than 5 min, is an incident.

## Consequences
- Positive: no new runtime, no external scheduler, and every job is testable in-process with a fixed clock.
- Positive: catch-up is explicit and test-covered (`DailyRunCatchUpIT`: the clock is moved past a missed slot and the app restarts).
- Negative: jobs share the API's JVM and connection pool (10). The batches are small and short, and the closure job touches ~15 classes a week, so the effect is negligible ⚠️ (to be confirmed by G8 with jobs enabled).
- Negative: more than one API instance would need ShedLock or a database lease for the fixed-rate jobs. The daily run is already safe, and `SKIP LOCKED` keeps the email sender safe. The trigger to revisit is a second instance.

## Alternatives considered
- **Host cron or a separate worker container calling the API:** another moving part for the operator, and catch-up still has to be built. Rejected.
- **A precise timer per class (one scheduled task at each cut-off):** lost on restart, needs rescheduling on every class edit, and the 60 s poll already meets "within 5 minutes" with margin. Rejected.
- **Quartz with a JDBC job store:** a new technology for what four `@Scheduled` methods and one table do. Rejected (pack rule: no new technology without a forcing NFR).
- **ShedLock now:** not needed with one instance. Deferred to the trigger above.
