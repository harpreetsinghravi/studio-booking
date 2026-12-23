# ADR-007: Sign-in lockout and link-request limits as in-memory counters in the API

- **Status:** accepted
- **Date:** 2026-12-21
- **Requirements:** FR-16, FR-17, FR-20, FR-14; NFR-12; SRS §4.1 (rate-limit counters kept for the window, ≤ 1 h)

## Context
- NFR-12 sets four limits:
  - 5 consecutive failed sign-ins per email in 15 min lock that address for 15 min, even with the right password (AC-02.3), and the response says when to retry (FR-17);
  - 30 sign-in attempts per IP in 15 min;
  - 5 password-reset requests per email per hour;
  - 5 confirmation emails per mailbox per hour, sign-ups included (CR-2; before it, 5 requests per email).
- FR-16 and FR-20 forbid revealing whether an account exists. If only *existing* addresses could be locked, six attempts would reveal which addresses are registered.
- The template keeps lockout state in `users.failed_login_attempts` and `locked_until`, which exist only for known accounts. nginx adds a per-IP request rate (10/min, burst 5) on `/api/v1/auth/login`.
- One API instance. Counter state is PII-adjacent (emails and IPs) and must not outlive its window (SRS §4.1).

## Decision
1. **`auth.AbuseLimiter`** keeps sliding-window counters in a bounded in-memory map (`ConcurrentHashMap`, at most 50,000 keys, expired keys evicted every minute and on access). Keys are `SHA-256(purpose ‖ normalised email)` or `SHA-256(purpose ‖ client IP)`, so raw emails and IPs are not kept even in memory. No library: the pack has none and the logic is ~100 lines with unit tests.
   - Login per email: the count holds for simultaneous attempts too (see "Reservation" below). The failure count resets on success, and the 5th failure within 15 min sets `blockedUntil = now + 15 min`. It applies the same way to unknown emails (FR-16).
   - A password set through an emailed link (CONFIRM_EMAIL, RESET_PASSWORD or SET_PASSWORD) clears the address's failures and `blockedUntil` once the change is committed (FR-17, CR-1). Asking for a link clears nothing, and the per-IP count is never cleared.
   - Login per IP: 30 attempts per 15 min, successful ones included.
   - Reset requests: 5 per address per hour. Confirmation emails, sign-ups included: 5 per mailbox per hour; the key drops the part from "+" to "@" (CR-2), the stored address keeps it.
   - Sign-ups and resends: 30 per IP per 15 min each, counted apart from sign-in (as built in 2a). Every per-IP key uses the first 64 bits of an IPv6 address, because one client can use a whole /64.
   - **Reservation** (added 2026-12-22 after the 0a review): before the password check, an attempt atomically takes one of the address's five places, so recorded failures plus checks in progress never exceed five. The place is settled on success or failure and given back on any other exit, which counts nothing. An attempt that finds no free place **waits** for a check to finish, for at most 10 s of real time: it is then locked out if the failures reached five, and goes ahead if not, so several devices signing in at once all get in (NFR-05). Refusing at once would have turned correct simultaneous sign-ins away.
2. **Answers:**
   - A blocked sign-in gets 423 `sign-in-locked` with `retryAt` (studio-time display in the SPA) and a `Retry-After` header. The check runs *before* the password, so a correct password during a lock is refused too (AC-02.3).
   - An IP over its limit gets 429 `rate-limited` with `Retry-After`.
   - A sign-in that waited the full 10 s without getting a place also gets 429 `rate-limited`, with `Retry-After: 1`. It counts as neither a failure nor a password check.
   - A link request over the limit still answers 202 with the same body (FR-20) and simply sends nothing. A sign-up over the mailbox limit answers 201 as usual and stores and sends nothing (CR-2).
3. **Client IP:** `request.getRemoteAddr()` with `server.forward-headers-strategy: native` behind nginx. The template's `nginx/proxy.inc` sends `X-Forwarded-For $proxy_add_x_forwarded_for`, which *appends* to whatever the client sent. When the direct peer is itself on a private range (the Docker gateway on the Mac), Tomcat's remote-IP handling can walk left into client-forged values ⚠️ (reasoning from Tomcat's internal-proxy rules, to be confirmed by a test). Slice 0 therefore changes this app's `proxy.inc` to `proxy_set_header X-Forwarded-For $remote_addr;`, which overwrites the header. An API test sends a forged `X-Forwarded-For` and asserts the limiter keys on the real peer. This is a candidate fix for the factory pack too; it is reported to the orchestrator and not changed here.
4. **nginx stays as the outer layer** (per-IP request rate on the login location). Both layers are tested: API tests for NFR-12's exact numbers, and a gate stack that raises the nginx limits for E2E, as the template already does.

## Consequences
- Positive: enumeration-safe (known and unknown addresses behave identically, except that a lock can end early after a password is set by link, architecture §9.3), nothing persisted, so retention ≤ 1 h holds by construction. Simple to test with a fixed `Clock`.
- Negative: counters reset on API restart. An attacker can't trigger a restart, and the operator restarting during an attack is acceptable.
- Negative: not shared across instances. The trigger to revisit is a second instance, then a PostgreSQL table with the same keys and a 1 h purge.

## Alternatives considered
- **Template columns on `users`:** lock only known accounts, which leaks enumeration, and they are PII state in the database. Rejected.
- **A `throttle_counters` table:** works across instances but needs purge jobs and adds write load to every sign-in. Deferred to the multi-instance trigger.
- **Bucket4j or a Redis-backed limiter:** new technology for four counters. Rejected.
