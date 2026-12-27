# ADR-005: Transactional email outbox, sent over SMTP by the Spring Boot mail starter; Mailpit as the local mailbox

- **Status:** accepted. Mailpit is covered by the A1 approval (2026-12-21) of `docs/design/stack-decision.md` §6, which lists it as the one addition outside pack #1. The A1 request names it explicitly. So this ADR does **not** need a further human decision.
- **Date:** 2026-12-21
- **Requirements:** FR-47..FR-53, FR-85, FR-94; NFR-08, NFR-16, NFR-21, NFR-28; ASSUMPTION-14, ASSUMPTION-17, ASSUMPTION-24, ASSUMPTION-33

## Context
- 10 transactional templates (`06-screens.md`). No email failure may undo the change that caused it (FR-53, NFR-08). Retries must be ≥ 5 over 24 h with growing delays, and a final failure is logged for the operator (NFR-08).
- Outbox rows hold recipient addresses and are deleted 30 days after they are sent or finally fail (NFR-28). In the pilot every email goes to a local catcher and none reaches a real address (ASSUMPTION-14). Later a provider is reached over SMTP (stack decision §2, T2).
- Expected volume is ~830 emails a month. A class cancellation produces ≤ 30 + waitlist emails at once.
- The pack has no mail dependency. `spring-boot-starter-mail` (Jakarta Mail, `JavaMailSender`) is a Spring Boot starter managed by the Boot BOM, so it is a new dependency inside the pack's framework, not a new technology.

## Decision
1. **Outbox in the same transaction.** The `notifications` module's API `Notifications.enqueue(EmailRequest)` inserts one `email_outbox` row in the caller's transaction (`Propagation.MANDATORY`). The row holds the template id, the recipient address and a minimal JSON payload snapshot: names, class title, instants, link URL. If the business change rolls back, no email exists; if it commits, the email is durably queued.
2. **Sender job** (ADR-002), every 15 s:
   - Transaction 1 claims ≤ 20 due rows (`status = 'PENDING' AND next_attempt_at ≤ now`, `FOR UPDATE SKIP LOCKED`), sets `claimed_until = now + 5 min` and `attempts + 1`, and commits.
   - Each row is then rendered and sent with `JavaMailSender`, with SMTP connect, read and write timeouts of 10 s.
   - Transaction 2 per row: `SENT` and `sent_at`, or `PENDING` with `next_attempt_at = now + backoff(attempts)`, or after the last attempt `FAILED` with `failed_at` and a WARN log `email-failed outboxId=… template=…` (no address, NFR-16).
   - Backoff after attempt 1..6: 1 min, 5 min, 30 min, 2 h, 6 h, 15 h. That is 7 attempts, 6 of them retries, spread over ≈ 23.6 h (NFR-08: ≥ 5 retries over 24 h).
   - **`SKIPPED` (added in 3b):** an email that stopped being true before it went out is finished without being sent, and isn't a failure; `last_error` holds the reason. The command that makes it untrue skips it in its own transaction: cancelling a class or a booking skips the pending "Booking confirmed" and "You have a seat"; a new booking skips that customer's pending "No seat came free" and "Booking cancelled" for the class. The sender skips "No seat came free" once the class has started. "Class cancelled" is never skipped. An email already being sent still arrives.
   - A crash between sending and recording means the row is re-claimed after `claimed_until` and sent again. Delivery is **at least once**, and a rare duplicate is accepted.
3. **Rendering at send time** from the payload, with templates as Java text blocks in `notifications.templates`, plain text plus HTML (multipart/alternative). Every interpolated value is HTML-escaped with Spring's `HtmlUtils.htmlEscape`, and CR and LF are stripped from anything used in a header (threat T-4). Sender name = studio name; subject = event + class or account (FR-94); footer = studio name and postal address from `studio` config. No new template engine. The ux-designer owns the copy (content inventory C-12).
4. **Links** use `app.public-base-url` (env `APP_PUBLIC_BASE_URL`) and carry tokens in the fragment (ADR-004).
5. **Environment:** `spring.mail.host/port/username/password` from env (`MAIL_HOST`, `MAIL_PORT`, …). In compose, a `mailpit` service (`axllent/mailpit`, image pinned by tag and digest in slice 0, arm64; https://github.com/axllent/mailpit, MIT, accessed 2026-12-21). It runs in profiles `full` and `e2e` with its SMTP port on the compose network only and its web UI published on `127.0.0.1:8025` only. E2E tests read messages through Mailpit's HTTP API ⚠️ (endpoint paths to verify in slice 0 against the pinned version's API docs).
6. **Retention:** the daily run deletes rows 30 days after `finished_at`, whether sent, failed or skipped (NFR-28). Payloads are minimal: no password, and no token except inside the link URL of the link emails, which stops working within 72 h anyway.
7. **Staff get no booking emails (FR-52):** booking-related enqueue calls only ever take the booking's customer as recipient. A unit test asserts that no booking flow enqueues a staff address.

## Consequences
- Positive: email failure can never roll back a booking (FR-53), retries survive restarts, and swapping Mailpit for a provider at A4 is a configuration change (SMTP).
- Positive: tests assert on outbox rows (fast, deterministic) and E2E asserts on real delivered mail in Mailpit.
- Negative: emails go out up to ~15 s after the change. Acceptable, since no requirement sets an email latency.
- Negative: rare duplicate emails after a crash (at least once). Acceptable for transactional notices.
- Neutral: the outbox holds PII for 30 days. It is listed in the data model's PII table and in the privacy notice (FR-91, "email records").

## Alternatives considered
- **Sending inside the business transaction or `@TransactionalEventListener(AFTER_COMMIT)` with direct SMTP:** loses emails on crash or SMTP outage, and the 24-hour retry schedule would need a store anyway. Rejected.
- **Spring Modulith event publication registry (`spring-modulith-events-jpa`):** gives at-least-once listener delivery, but its retry schedule is "resubmit incomplete on restart or on demand", so a 24-hour backoff would still have to be built. Rejected for now.
- **Thymeleaf for templates:** a new dependency for 10 short templates. Rejected; reconsider if the designer's HTML grows complex.
- **A provider HTTP API:** an external account in the pilot, which fails HC-1. SMTP keeps it swappable.
