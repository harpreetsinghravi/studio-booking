# ADR-007: Sign-in lockout and link-request limits as in-memory counters in the API

- **Status:** accepted
- **Date:** 2026-12-21
- **Requirements:** FR-16, FR-17, FR-20, FR-14; NFR-12; SRS §4.1 (rate-limit counters kept for the window, ≤ 1 h)

## Context
- NFR-12 sets four limits:
  - 5 consecutive failed sign-ins per email in 15 min lock that address for 15 min, even with the right password (AC-02.3), and the response says when to retry (FR-17);
  - 30 sign-in attempts per IP in 15 min;
  - 5 password-reset requests per email per hour;
  - 5 confirmation emails per address per hour, sign-ups included, and 5 per hour shared by all "+" variants of a mailbox (CR-2; before it, 5 requests per email, first sign-ups not counted).
- FR-16 and FR-20 forbid revealing whether an account exists. If only *existing* addresses could be locked, six attempts would reveal which addresses are registered.
- The template keeps lockout state in `users.failed_login_attempts` and `locked_until`, which exist only for known accounts. nginx adds a per-IP request rate (10/min, burst 5) on `/api/v1/auth/login`.
- One API instance. Counter state is PII-adjacent (emails and IPs) and must not outlive its window (SRS §4.1).

## Decision
1. **`auth.AbuseLimiter`** keeps sliding-window counters in a bounded in-memory map (`ConcurrentHashMap`, at most 50,000 keys, expired keys evicted every minute and on access). Keys are `SHA-256(purpose ‖ normalised email)` or `SHA-256(purpose ‖ client IP)`, so raw emails and IPs are not kept even in memory. No library: the pack has none and the logic is ~100 lines with unit tests.
   - Login per email: the count holds for simultaneous attempts too (see "Reservation" below). The failure count resets on success, and the 5th failure within 15 min sets `blockedUntil = now + 15 min`. It applies the same way to unknown emails (FR-16).
   - A password set through an emailed link (CONFIRM_EMAIL, RESET_PASSWORD or SET_PASSWORD) clears the address's failures and `blockedUntil` once the change is committed (FR-17, CR-1). Asking for a link clears nothing, and the per-IP count is never cleared.
   - Login per IP: 30 attempts per 15 min, successful ones included.
   - Reset requests: 5 per address per hour.
   - **Confirmation emails, sign-ups included (CR-2): two counts of 5 per hour.** An address without a "+" has its own count. All "+" variants of a mailbox share one: the key is the address without the part from the first "+" to the "@", marked as the shared one. So `ana+1@` to `ana+5@` use up the shared count and never touch `ana@`. A mailbox gets at most 10 of these emails an hour. A "+" at the very start doesn't make a variant. The stored address keeps its "+" part.
     - Why two: with one count, a stranger could use it up through `ana+1@` to `ana+5@`. Ana's own sign-up would then store and send nothing, although no working link to `ana@` exists. With her own count used up, the last link sent to `ana@` is less than an hour old and still works.
     - The window is a sliding 60 minutes: the sixth request 59:59 after the first finds no place, at 60:00 it does.
   - **The address is judged first; only a new or unconfirmed one takes a place; a failed sign-up gives it back** (CR-2). So a confirmed address answers 409 whatever the counts say, and sign-ups for it use up nothing.
     - **Who calls whom:** the status is known in `accounts`, the counters live in `auth`, and `accounts` may not depend on `auth`. So `accounts` declares the port `ConfirmationEmailLimit` (take a place for this address: yes or no), and `auth` implements it on `AbuseLimiter`, as `booking` implements the port `ClassSeatHooks` of `classes`. The dependency stays `auth` → `accounts`.
     - Order inside one sign-up: `auth` checks the per-IP limit → `CustomerSignUps` in `accounts` opens the transaction → `AddressClaims` judges the address (ADR-004 point 9) → the port takes a place → the account, link and email are stored. No place: nothing is stored and the answer is the usual 201. Resend and the reset request of an unconfirmed address take their place the same way, after the account is judged and locked.
     - The implementation in `auth` registers a transaction synchronisation and gives the place back when the transaction rolls back. A sign-up that loses the unique index and runs again therefore takes one place, not two.
   - **Emails that confirm a change of address (built in 4b):** the same two limits and the same port, but in counts of their own. In a shared count, a signed-in stranger could ask five times to change to `ana@`; Ana's sign-up would then be blocked without a working link, the fault described above. Over the limit the answer is the usual 202, nothing is stored or sent, and the last link keeps working.
   - Sign-ups, resends and email-change requests (4b): 30 per IP per 15 min each, counted apart from sign-in (as built in 2a). Every per-IP key uses the first 64 bits of an IPv6 address, because one client can use a whole /64.
   - **Reservation** (added 2026-12-22 after the 0a review): before the password check, an attempt atomically takes one of the address's five places, so recorded failures plus checks in progress never exceed five. The place is settled on success or failure and given back on any other exit, which counts nothing. An attempt that finds no free place **waits** for a check to finish, for at most 10 s of real time: it is then locked out if the failures reached five, and goes ahead if not, so several devices signing in at once all get in (NFR-05). Refusing at once would have turned correct simultaneous sign-ins away.
2. **Answers:**
   - A blocked sign-in gets 423 `sign-in-locked` with `retryAt` (studio-time display in the SPA) and a `Retry-After` header. The check runs *before* the password, so a correct password during a lock is refused too (AC-02.3).
   - An IP over its limit gets 429 `rate-limited` with `Retry-After`.
   - A sign-in that waited the full 10 s without getting a place also gets 429 `rate-limited`, with `Retry-After: 1`. It counts as neither a failure nor a password check.
   - A link request over the limit still answers 202 with the same body (FR-20) and simply sends nothing. A sign-up over the limit for confirmation emails answers 201 as usual and stores and sends nothing (CR-2).
3. **Client IP:** `request.getRemoteAddr()` with `server.forward-headers-strategy: native` behind nginx. The template's `nginx/proxy.inc` sends `X-Forwarded-For $proxy_add_x_forwarded_for`, which *appends* to whatever the client sent. When the direct peer is itself on a private range (the Docker gateway on the Mac), Tomcat's remote-IP handling can walk left into client-forged values ⚠️ (reasoning from Tomcat's internal-proxy rules, to be confirmed by a test). Slice 0 therefore changes this app's `proxy.inc` to `proxy_set_header X-Forwarded-For $remote_addr;`, which overwrites the header. An API test sends a forged `X-Forwarded-For` and asserts the limiter keys on the real peer. This is a candidate fix for the factory pack too; it is reported to the orchestrator and not changed here.
4. **nginx stays as the outer layer** (per-IP request rate on the login location). Both layers are tested: API tests for NFR-12's exact numbers, and a gate stack that raises the nginx limits for E2E, as the template already does.
5. **A customer's own bookings and waitlist joins are counted from their rows, not in `AbuseLimiter`** (proposed: change proposal 3, D4, with CR-3; FR-26, FR-40, NFR-12; threat D-4, OI-J1).
   - **Limits:** at most 20 bookings in any 60 minutes, and at most 5 of the same class in any 24 hours (elapsed time). Counted: rows with `source = 'SELF'` of this customer by `booked_at`, cancelled ones included. Not counted: bookings by staff, promotions, and refused tries, so pressing again never makes the wait longer.
   - **`joinWaitlist` (limit built in 2c-fix; joining itself since 3a):** the same numbers in a count of its own, from `waitlist_entries` with `source = 'SELF'` by `joined_at`, whatever became of the entry. Same answer and same place in the order: after its own refusals, with the account row locked before counting. The promotion itself is never limited: refusing it would leave a free seat and break FR-44.
   - **Lower bound only:** count `booked_at > now − window`, without `booked_at <= now`. `now` is read after the class lock but before the account lock, so a parallel booking of another class can read a later `now`, get the account lock first and commit a later `booked_at`. With an upper bound that row would be missed and both would pass. The same for `joined_at`. Test: `BookingLimitConcurrencyIT`.
   - **Answer:** 429 `rate-limited`, with `Retry-After` = the seconds until the oldest counted booking leaves its window (the later time, if both limits are reached). At exactly 60 minutes or 24 hours the next booking goes through, as in NFR-12.
   - **Order:** last, after `already-booked`, `class-full`, `class-started` and `class-cancelled`, and after `CustomerActivity.recordBooking`, before the insert. That call locks the account row, so simultaneous requests for different classes can't pass the limit together. The refusal rolls everything back.
   - **Cancelling is never limited** (FR-37). Every cancellation needs a booking, and every seat a customer gets without booking it comes from a waitlist place they joined (or from staff). So limiting bookings and joins limits the loop.
   - **What that means for emails:** an own booking leads to at most two (confirmed, cancelled), and so does an own waitlist place (promoted, then cancelled; or not promoted). One account can therefore start at most 80 emails an hour, and at most 20 a day through one class. This bounds what is started, not what arrives within one hour: waitlist places joined earlier can be promoted later, all together. Without the limit on joins, two accounts could cancel and rejoin a full class in turn without end, each cancellation promoting the other.
   - **Why not `AbuseLimiter`:** the SRS keeps rate-limit counters for at most an hour (§4.1), and one of the windows is a day; a restart would clear it; and `booking` may not depend on `auth`. The rows exist already and are served by `ix_bookings_customer_id` (joins: `ix_waitlist_entries_customer_id`, there since 3a): no extra migration, nothing new is stored.

## Consequences
- Positive: enumeration-safe (known and unknown addresses behave identically, except that a lock can end early after a password is set by link, architecture §9.3), nothing persisted, so retention ≤ 1 h holds by construction. Simple to test with a fixed `Clock`.
- Negative: someone who signs up with a "+" address can be kept out for as long as a stranger keeps using up the shared count; the plain address still works (architecture §9.3). Other alias styles, such as dots in Gmail addresses, are not recognised.
- Negative: counters reset on API restart. An attacker can't trigger a restart, and the operator restarting during an attack is acceptable.
- Negative: not shared across instances. The trigger to revisit is a second instance, then a PostgreSQL table with the same keys and a 1 h purge.

## Alternatives considered
- **Template columns on `users`:** lock only known accounts, which leaks enumeration, and they are PII state in the database. Rejected.
- **A `throttle_counters` table:** works across instances but needs purge jobs and adds write load to every sign-in. Deferred to the multi-instance trigger.
- **Bucket4j or a Redis-backed limiter:** new technology for four counters. Rejected.
