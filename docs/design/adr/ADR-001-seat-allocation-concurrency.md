# ADR-001: Seat allocation by a per-class row lock with database-enforced invariants

- **Status:** accepted
- **Date:** 2026-12-21
- **Requirements:** FR-26..FR-29, FR-37, FR-39..FR-46, FR-61..FR-63, FR-72, FR-83; RULE-01, RULE-02, RULE-07, RULE-08; NFR-03, NFR-04, NFR-05; time rule 1

## Context
- A class has 1–30 seats. Up to 20 customers may want the last seat in the same instant (NFR-03). The same class also sees cancellations, promotions, capacity changes, class cancellation, account closure and the cut-off job at the same time (NFR-04).
- The invariants are: Confirmed ≤ capacity; before the cut-off, no free seat while an entry is Waiting; at most one Confirmed booking or Waiting entry per customer and class, never both; nothing Confirmed or Waiting on a Cancelled class; one terminal status per entry, set once; no promotion at or after the cut-off. Whether an action is before a deadline is decided by the time the storing transaction reads when it checks (time rule 1).
- Volumes are tiny (~600 bookings a month; 10× set 72,000 bookings). One API instance (stack decision). PostgreSQL 18 at READ COMMITTED, the pack default (spring-expertise persistence.md §4).
- The pack prefers optimistic locking for user edits and allows pessimistic locks "for counters or queues, with a timeout". A seat pool with a waitlist is a counter plus a queue.

## Decision
1. **One mutex per class: the `classes` row.** Every command that can change seats or the waitlist of a class first runs `SELECT … FROM classes WHERE id = :id FOR UPDATE` (Spring Data `@Lock(PESSIMISTIC_WRITE)`), then reads `now` from the injected `Clock`, then checks every rule and writes, then commits. Commands: book (customer or staff), cancel (customer or staff), join, leave, promote, capacity change, class cancel, class start/duration edit, account closure (for each affected class), the cut-off job. Because the time is read after the lock is granted, a request that waited for the lock is judged on its own time, not on the time it arrived.
2. **Global lock order: classes in ascending id, then accounts.** Account closure first finds the customer's affected classes, locks them in id order, then locks the account row (`FOR UPDATE`), then re-checks its list; if the customer gained a booking in between, it rolls back and starts again. Booking and promotion touch the customer's account row only after the class lock (the FK check takes `FOR KEY SHARE`; the activity update takes `FOR NO KEY UPDATE`, which does not conflict with `FOR KEY SHARE`). This order rules out lock cycles between these commands.
3. **Bounded waits and retries.** Every connection runs with `lock_timeout = 3s` and `statement_timeout = 10s` (`spring.datasource.hikari.connection-init-sql`). A small `TransactionRetry` helper in `common` reruns a whole command up to 3 times on SQLSTATE `40P01` (deadlock), `55P03` (lock not available) or `40001`; after that the API answers 503 `busy` with `Retry-After: 2`. Commands are safe to rerun because each re-reads state under the lock.
4. **The database enforces the invariants even if application code is wrong.**
   - `classes.confirmed_count` and `classes.waiting_count` are maintained by row triggers on `bookings` and `waitlist_entries`, and the application maps them read-only. Their CHECK constraints make overbooking impossible: `confirmed_count BETWEEN 0 AND capacity`.
   - `CHECK (status <> 'CANCELLED' OR (confirmed_count = 0 AND waiting_count = 0))` means a class can only be Cancelled after its bookings and entries are, and nothing can be added to it afterwards.
   - Partial unique indexes: one Confirmed booking per (class, customer) and one Waiting entry per (class, customer).
   - `BEFORE INSERT` triggers refuse a Confirmed booking while the same customer has a Waiting entry for that class, and the other way round.
   - `BEFORE UPDATE` triggers refuse any status change out of a terminal status (bookings: anything other than Confirmed; entries: anything other than Waiting).
   - `classes.has_history`, set by trigger on the first booking or entry, backs the "never booked" delete rule (FR-65).
5. **Waitlist order comes from a sequence, not the clock.** `waitlist_entries.queue_no` comes from a PostgreSQL sequence. Values are assigned while the class lock is held, so their order is the join order. A position is the rank among Waiting entries, so positions never have gaps.
6. **The cut-off is recorded as well as computed.** The cut-off job sets `classes.waitlist_closed_at`. Promotion runs only if `now < start − 2 h` **and** `waitlist_closed_at IS NULL`, both under the class lock. A wall clock that steps backwards cannot reopen a closed waitlist.
7. **Promotion happens inside the freeing command.** Any command that frees a seat (cancel, staff cancel, closure, capacity increase) ends by calling `SeatAllocator.fillFromWaitlist(class, now)` in the same transaction. The loop promotes the lowest `queue_no` Waiting entry until no seat is free or no entry is Waiting (FR-44). Statement order inside a command is fixed: status updates are issued as immediate `@Modifying` statements, or the session is flushed, before the inserts that depend on them. Hibernate's default flush order runs inserts before updates, so without this the triggers would fire in the wrong order.
8. **Double submits (NFR-05).** No idempotency-key store. A second identical book or join finds the first one under the lock and gets 409 `already-booked` or `already-waiting`, carrying the existing id; the SPA shows that as the booked or waiting state, not as an error page. A second cancel or leave of the same item returns 200 with the unchanged item.

## Consequences
- Positive: correctness rests on one simple, explainable mechanism plus constraints that the concurrency tests can try to break. Nothing new is added to the stack. Requests for the same class queue for a few milliseconds each (20 requests ≈ 100–200 ms ⚠️ estimate, to be measured in G8), well inside the 800 ms write p95 (NFR-01).
- Positive: list screens read seat counts from two columns, with no aggregate query (FR-02, FR-57, NFR-01).
- Negative: the logic is split between Java and PL/pgSQL triggers. Mitigation: the triggers live in one repeatable migration (`R__booking_invariants.sql`), each has a comment naming the invariant, and integration tests cover each trigger on its own.
- Negative: the per-class lock serialises all writes to one class. That is acceptable at ≤ 30 seats; the trigger to revisit is more than ~50 writes per second on one class.
- Neutral: a request that finds the lock busy for more than 3 s gets a 503. The SPA retries once and then shows "The studio is busy, try again".

**How races are tested** (qa-engineer, slices 2–4):
- `LastSeatConcurrencyIT` (NFR-03): 20 virtual threads behind a `CountDownLatch`, each a different customer, book the last seat. Exactly 1 Confirmed, 19 × `class-full`, `confirmed_count = capacity`. Repeated 50 times (`@RepeatedTest(50)`) on Testcontainers PostgreSQL 18.
- `MixedOperationsConcurrencyIT` (NFR-04): a seeded random mix of 200 operations from 30 customers and 2 staff. A `MutableClock` is moved past the cut-off mid-run while the cut-off job is invoked, and a class cancellation is issued in 10 of the 20 runs. A snapshot reader thread checks every invariant on ≥ 20 consistent snapshots (`REPEATABLE READ` read-only transactions) and again at the end. The seed is logged so failures can be replayed.
- One test per trigger and constraint, each attempting the violation directly in SQL.
- Boundary tests at −1 s, 0 s and +1 s around each deadline with the fixed test clock (NFR-06).

## Alternatives considered
- **Optimistic locking on the class version with retry.** Under 20 simultaneous requests most attempts fail and retry, so latency becomes unpredictable. The waitlist queue needs ordering anyway. Rejected.
- **SERIALIZABLE isolation.** Correct, but every operation needs retry handling, failures under contention are hard to explain, and the protection is implicit rather than visible. Rejected.
- **A conditional UPDATE only (`UPDATE classes SET confirmed_count = confirmed_count + 1 WHERE confirmed_count < capacity`).** Enough for NFR-03, but not for the waitlist and promotion invariants of NFR-04, which need several statements under one lock. Kept as the trigger's CHECK backstop instead.
- **Advisory locks (`pg_advisory_xact_lock(class key)`).** Equivalent, but the class row lock also makes concurrent class edits and FK inserts wait, without a hand-made key space. Rejected.
- **An in-memory lock in the JVM.** Fails silently with a second instance and is invisible to SQL tests. Rejected.
