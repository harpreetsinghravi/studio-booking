# Change proposal 1: Studio Booking

> **Answers (2026-12-22):** the owner asked the orchestrator to use its best judgement. Taken as recommended: D1 yes, D2 yes, D3 yes, D4 allow as built. The edits are made after increment 1a merges and take effect only when the owner has seen the differences and re-approved A1 and A2 and recorded CR-1.

> **Changed after the design critique (2026-12-23):** see "After the critics" at the end. Where it differs from the text below, it wins.

Draft, 2026-12-22, architect. Nothing here is in force. The approved files are unchanged, and every edit below waits for the owner's decision.

## 1. Summary for the owner

Building slices 0 and 1 showed places where the approved design is incomplete, or says something slightly different from what works. This proposal collects them, so you decide once and re-approve once.

**Decisions**

| # | Question | Recommended | What people notice |
|---|---|---|---|
| D1 | Show the price, and until when the waitlist is open, on each class in the public schedule? | **Yes, both** | Visitors compare prices without opening each class. The approved page design already shows this; the data behind it was forgotten |
| D2 | Should setting a new password through an emailed link end the 15-minute sign-in lock? | **Yes** | Someone who forgot their password can sign in straight after resetting it, instead of being refused for up to 15 minutes |
| D3 | Must a new email address have a dot in its domain (`name@example.com`, not `name@example`)? | **Yes, for new addresses only** | A common typing mistake is caught at once, instead of the email never arriving |
| D4 | May someone who is already signed in sign in again, for example as another person? | **Yes, as built** | Nothing changes on screen. The approved permission table says no, and the app says yes |

**Corrections.** Section 3 lists 13 corrections where the documents catch up with the app or fix a mistake. They need no choice from you. Two change what people see: a rare "busy" moment gets a proper answer instead of a general error, and the refusal to deactivate a teacher links to the class list.

**Cost.** About **0.8 factory sessions**, one review pass included (0.4 to 1.5; judgement, not calibrated). The project goes from about 19.1 to about 19.9 expected sessions, inside the 16–22 you accepted at A2. The price stays $0, and there is no new service, technology or database change.

**Approvals**

| If you accept | You record |
|---|---|
| D1 and the corrections only | **A2** |
| Any of D2, D3 or D4 as well | **CR-1**, then **A1** and **A2** |

D2 to D4 change approved requirements. They don't add scope, but the proposal (§7) sends every change after M1 through a change request, so they need the short CR-1 record as well as A1 (section 5).

**When.** After increment 1a is merged and before 1b starts. Editing an approved file ends its approval at once, so doing it earlier would interrupt 1a.

**To answer:** "accept all recommendations", or name the ones you want different.

## 2. Decisions

"1a-fix" below means a short branch of its own between 1a and 1b, checked with gate scope 1a. Putting this work inside 1b would push 1b over the limit of one session per increment.

### D1. Price and waitlist time on schedule rows
**Source:** 1a contract gap 1, OI-D0. **Type:** design correction, A2 only.

| Option | For | Against |
|---|---|---|
| **A. Add both fields (recommended)** | Matches the approved SCR-01. No extra database query. One contract change instead of two | Two more fields per row |
| B. Price only | Slightly less | The waitlist line needs a second contract change in 3a |
| C. Neither; take both lines out of SCR-01 | No code | Visitors open every class to compare prices; the approved design gets worse |

**Why A:** FR-02 doesn't list the price, but it sets a minimum, and SCR-01 asks for the price on every row. No requirement changes.

**Wording fix included:** SCR-01 and `_shared.md` write "Waitlist open until Sat 8:00 AM" without the time zone, which FR-06 requires. The date is added too, because "Sat" alone is unclear for a class weeks away.

**Carried by:** 1a-fix (fields and price line); 3a (waitlist line, when joining exists).
**Compatible:** yes. `ClassSummary` gains fields, and the `ClassDetails` answer stays the same because it includes `ClassSummary`.

`docs/design/api/openapi.yaml`, `ClassSummary`, line 1781. Old:
```yaml
      required: [id, title, startAt, startLocal, endAt, durationMinutes, teacherName, capacity, seatsLeft, status, availability, waitlistOpen]
```
New:
```yaml
      required: [id, title, startAt, startLocal, endAt, durationMinutes, teacherName, capacity, seatsLeft, status, availability, waitlistOpen, promotionCutoff]
```
Lines 1809–1811. Old:
```yaml
        waitlistOpen:
          type: boolean
          description: True while the class is Full, Scheduled and before its promotion cut-off (FR-03)
```
New:
```yaml
        waitlistOpen:
          type: boolean
          description: True while the class is Full, Scheduled and before its promotion cut-off (FR-03)
        priceUsd:
          description: For information, paid at the studio; null when the class has no price (FR-05, AC-10.2)
          oneOf:
            - $ref: '#/components/schemas/MoneyUsd'
            - type: 'null'
        promotionCutoff:
          type: string
          format: date-time
          description: start minus 2 hours (RULE-08); the waitlist closes then
```
`ClassDetails`, lines 1816–1828. Old:
```yaml
          required: [description, started, promotionCutoff, cancelByIfBookedNow, cancellableOnlineIfBookedNow]
          properties:
            description:
              type: string
            priceUsd:
              oneOf:
                - $ref: '#/components/schemas/MoneyUsd'
                - type: 'null'
            started:
              type: boolean
            promotionCutoff:
              type: string
              format: date-time
```
New (both fields now come from `ClassSummary`):
```yaml
          required: [description, started, cancelByIfBookedNow, cancellableOnlineIfBookedNow]
          properties:
            description:
              type: string
            started:
              type: boolean
```
`docs/design/ux/pages/SCR-01-schedule.md`, line 18. Old:
```
                                     Waitlist open until Sat 8:00 AM
```
New:
```
                                     Waitlist open until Sat 16 Jan, 8:00 AM EST
```
Part of line 30. Old:
```
price "$45, paid at the studio" on every row, Full rows included (omitted only if the class has no price, AC-10.2).
```
New:
```
price "$45, paid at the studio" on every row, Full rows included (omitted if the class has no price, AC-10.2, and on Cancelled rows). A Full row also says "Waitlist open until {Sat 16 Jan, 8:00 AM EST}" while the waitlist is open (from increment 3a).
```
`docs/design/ux/pages/_shared.md`, part of line 18. Old:
```
SCR-01 row ("Waitlist open until Sat 8:00 AM")
```
New:
```
SCR-01 row ("Waitlist open until Sat 16 Jan, 8:00 AM EST")
```
**Code:** `ScheduleRow`, the `ClassRepository.upcoming` query, `ClassSummary`, `ClassViews.summary`; the generated client; `schedule-weeks.ts`, `schedule-page.html`.
**Tests:** `ClassScheduleIT` (price set, price absent, cut-off value; still 3 statements); `ContractConformanceIT`; `schedule-page.spec.ts` and `schedule-weeks.spec.ts` (price, no price, Cancelled); schedule visual baselines and axe states.

### D2. A completed password reset ends the sign-in lock
**Source:** OI-B7; recommended by the product-owner review of 0b. **Type:** requirement change (FR-17): CR-1, A1 and A2.

Today, five wrong passwords lock an address for 15 minutes. Someone who then resets the password is still refused, with the new and correct one.

| Option | For | Against |
|---|---|---|
| A. Leave it | No work | The person who did the right thing is refused; likely phone calls to the studio |
| **B. Setting a password through an emailed link ends the lock (recommended)** | The person has just proved they control the mailbox | A small new signal and a few more guesses (below) |
| C. Asking for a reset ends the lock | Simplest for the person | **Unsafe:** anyone can ask for a reset, so an attacker could lift the lock at will |

B covers both emailed links, the reset link and the staff invitation. The proof is the same, and both use one code path.

**Security**
- **An attacker can't use it alone.** It needs the single-use link from the mailbox. Someone who holds the mailbox can already take over the account.
- **More guesses, but few.** The lock allows about 20 wrong passwords an hour per address. At most 5 reset links are sent per hour, so completed resets add at most 25, against a new password of 15 or more characters that is not on the blocklist.
- **The limit per connection stays:** 30 attempts per 15 minutes are not reset.
- **A new, small signal.** Someone who locked an address and keeps trying could see the lock end early. That tells them the address has an account and that its password was just set. Sign-up already reveals whether an address is registered (ASSUMPTION-19), so this is recorded as a residual risk.
- **Locking someone out on purpose** stays possible, as today. The owner of the address now has a way back in.
- **Guidance.** OWASP suggests letting people use the forgotten-password route while an account is locked. NIST SP 800-63B-4 (§3.2.2) says earlier failures should be disregarded after a successful authentication; applying that to a completed reset is our reading, not NIST's words.

**Carried by:** 2a, before the first customers exist. OI-B13 already repeats the reset tests with a customer there.
**Compatible:** yes. No request or answer changes shape.

`docs/spec/02-requirements.md`, line 58. Old:
```
| FR-17 | If 5 consecutive sign-in attempts for one email address fail within 15 minutes, then the system shall refuse sign-in for that address for 15 minutes and show when it can be tried again. | Must | BR-08, NFR-12 | US-02 |
```
New:
```
| FR-17 | If 5 consecutive sign-in attempts for one email address fail within 15 minutes, then the system shall refuse sign-in for that address for 15 minutes and show when it can be tried again. When a password is set through a valid emailed link for that address, the system shall end the refusal at once and disregard the earlier failed attempts. (Changed by CR-1.) | Must | BR-08, NFR-12 | US-02, US-06 |
```
`docs/spec/04-user-stories.md`, line 46. Old:
```
- Generic failure message; 5 failures in 15 minutes lock the address for 15 minutes.
```
New:
```
- Generic failure message; 5 failures in 15 minutes lock the address for 15 minutes. Setting a password through an emailed link ends the lock (AC-06.7).
```
Part of line 145. Old:
```
Traces: FR-20, FR-21, FR-22, NFR-12
```
New:
```
Traces: FR-17, FR-20, FR-21, FR-22, NFR-12
```
Lines 169–171. Old:
```gherkin
AC-06.6  Given Ana has a valid reset link
         When she enters a 14-character password
         Then it is refused with "Use at least 15 characters"
```
New:
```gherkin
AC-06.6  Given Ana has a valid reset link
         When she enters a 14-character password
         Then it is refused with "Use at least 15 characters"
AC-06.7  Given sign-in for Ana's email is refused after 5 failed attempts
         When she sets a new valid password through her reset link
         Then she can sign in with the new password at once
```
`docs/spec/SRS.md`, part of line 7. Old:
```
| Version | 1.1 for A1 · 2026-12-21 · product analyst (P3;
```
New:
```
| Version | 1.2 for change request CR-1 · {date of the edit}; before it 1.1 for A1 · 2026-12-21 · product analyst (P3;
```
Two parts of line 314. Old, then new:
```
Counts (after A1 fix round 1):
· 188 AC ·
```
```
Counts (after CR-1):
· 189 AC ·
```
`docs/design/slice-scope.yaml`, end of the `2a` list (line 11). Old:
```yaml
AC-17.1, AC-17.2, AC-17.3],
```
New:
```yaml
AC-17.1, AC-17.2, AC-17.3, AC-06.7],
```
`docs/design/dev-plan.md`:

| Line | Old | New |
|---|---|---|
| 5 | `(40 stories, 188 ACs)` | `(40 stories, 189 ACs)` |
| 17 | `10 (all Must): US-40, 15, 16, 17, 18, 19, 20, 21, 22, 23 \| 42 \|` | the same with `43` |
| 20 | `**188**` | `**189**` |
| 69 | `Twelve ACs have a "Then" clause that needs a capability from a later increment.` | `Thirteen ACs need a capability from a later increment.` |
| after 75 | (new row) | `\| AC-06.7 (a completed reset ends the sign-in lock; added by CR-1) \| US-06 (0b) \| the lock change of CR-1 and customer accounts \| 2a \|` |
| 302 | `AC-17.1..17.3 (16).` | `AC-17.1..17.3, plus AC-06.7 (17).` |
| 497 | `(166 of 166 Must ACs)` | `(167 of 167 Must ACs)` |
| 549 | `traceability 166/166 Must` | `traceability 167/167 Must` |
| 555 | `188 assigned`; `2a 16`; `of which 12 are carried`; `Must ACs: 166` | `189 assigned`; `2a 17`; `of which 13 are carried`; `Must ACs: 167` |

(`\|` in this table stands for a plain `|` in the file.)

`docs/design/api/openapi.yaml`, `login`, lines 55–57. Old:
```yaml
        case answers invalid-credentials with the same timing (FR-16). Five consecutive failures for one
        address within 15 minutes block that address for 15 minutes, known or unknown, even with the right
        password (FR-17, ADR-007). Rotates the session id and the CSRF token.
```
New:
```yaml
        case answers invalid-credentials with the same timing (FR-16). Five consecutive failures for one
        address within 15 minutes block that address for 15 minutes, known or unknown, even with the right
        password (FR-17, ADR-007). A password set through an emailed link ends the block. Rotates the
        session id and the CSRF token.
```
`setPasswordWithLink`, lines 285–286 and 290. Old:
```yaml
        characters, blocklist). Invalid links answer 422 link-expired, link-used, link-superseded or
        link-invalid. Does not start a session.
```
```yaml
      x-requirements: [FR-21, FR-22, FR-75, NFR-10]
```
New:
```yaml
        characters, blocklist). Success also ends a sign-in block on the account's address and clears its
        failed attempts (FR-17). Invalid links answer 422 link-expired, link-used, link-superseded or
        link-invalid. Does not start a session.
```
```yaml
      x-requirements: [FR-17, FR-21, FR-22, FR-75, NFR-10]
```
`docs/design/architecture.md`, part of line 75. Old:
```
`AccountActivity`, `AccountErasure`; DTOs
```
New:
```
`AccountActivity`, `AccountErasure`, the event `PasswordSetByLink` (heard by `auth`, FR-17); DTOs
```
Line 133. Old:
```
- **Abuse limits:** in-memory, keyed by hashed email or IP (ADR-007). nginx keeps the per-IP login rate as the outer layer.
```
New:
```
- **Abuse limits:** in-memory, keyed by hashed email or IP (ADR-007). A password set through an emailed link ends the address's sign-in block and clears its failures; the per-IP count stays. nginx keeps the per-IP login rate as the outer layer.
```
§9.3, new row after line 279:
```
| A sign-in lock that ends early shows an attacker who caused it that the address has an account and its password was just set (CR-1) | Needs constant probing in the same 15 minutes; sign-up already reveals registration (ASSUMPTION-19) | Studio owner |
```
`docs/design/adr/ADR-007-abuse-limits-in-memory.md`, new bullet after line 19:
```
   - A password set through an emailed link (RESET_PASSWORD or SET_PASSWORD) clears the address's failures and `blockedUntil` once the change is committed (FR-17, CR-1). Asking for a link clears nothing, and the per-IP count is never cleared.
```
`docs/design/ux/pages/SCR-04-sign-in.md`, part of line 29. Old:
```
error "Too many failed attempts. Try again after 9:19 AM EST." (time of unlock, with zone)
```
New:
```
error "Too many failed attempts. Try again after 9:19 AM EST, or reset your password to sign in sooner." (time of unlock, with zone; "reset your password" links to SCR-06; the same for known and unknown addresses)
```
**Code:** `PasswordLinks.setPassword` publishes the event and `auth` listens with `@TransactionalEventListener`, which runs after commit by default. The dependency stays `auth` → `accounts`, and a rolled-back change lifts nothing. The event's `toString` must not contain the address (NFR-16). `AbuseLimiter` gets one method that clears failures and block but keeps checks in progress. The lock message in `sign-in-page.ts` changes.
**Tests:** `AbuseLimiterTest` (clears failures and block, keeps checks in progress, five new failures lock again); `PasswordResetIT` for AC-06.7, plus: a refused reset lifts nothing, asking for a link lifts nothing, another address stays locked, the per-IP count stays; one E2E run from lock to sign-in.

### D3. New email addresses need a dotted domain
**Source:** OI-C2. **Type:** requirement change (field rule): CR-1, A1 and A2.

| Option | For | Against |
|---|---|---|
| A. Leave it | No work; the format rules do allow it | `ana@gmail` is accepted and no email ever arrives. The account can't be confirmed, and the person doesn't know why |
| **B. Require it where a new address is stored (recommended)** | Catches the mistake while the person is looking at it. The error text already says "like name@example.com" | Addresses such as `x@localhost` can't be used, which matters only on a private network |
| C. Require it everywhere, sign-in and reset included | One rule | An existing account with such an address could no longer sign in or reset |

B applies to the staff invitation, sign-up, email change and the first admin's address in the configuration.

**Carried by:** 1b (invitation, first admin), 2a (sign-up), 4b (email change).
**Compatible:** strictly speaking **no**: `inviteStaff` refuses addresses it accepts today. The only client is our own web app and nothing is live, so `/api/v1` stays. Existing accounts are not affected.

`docs/spec/02-requirements.md`, line 179. Old:
```
| Email address | Required; valid email syntax; at most 254 characters; unique across all accounts ignoring letter case |
```
New:
```
| Email address | Required; valid email syntax; a new address needs a domain with a dot (`name@example.com`, not `name@example`; CR-1); at most 254 characters; unique across all accounts ignoring letter case |
```
`docs/design/api/openapi.yaml`, lines 1608–1611. Old:
```yaml
    Email:
      type: string
      format: email
      maxLength: 254
```
New:
```yaml
    Email:
      type: string
      format: email
      maxLength: 254
      description: An address to look up (sign-in, password reset)
    NewEmail:
      type: string
      format: email
      maxLength: 254
      pattern: '^[^@\s]+@([^@\s.]+\.)+[^@\s.]{2,}$'
      description: An address to store; its domain must contain a dot. Refused with code email
```
The reference changes in three schemas: `SignUpRequest.email` (line 1669), `InviteStaffRequest.email` (line 2520) and `EmailChangeRequest.newEmail` (line 1925). Old:
```yaml
          $ref: '#/components/schemas/Email'
```
New:
```yaml
          $ref: '#/components/schemas/NewEmail'
```
No page spec changes: the messages stay as they are.
**Code:** one shared constraint in `common/validation` that reports code `email`, used by `InviteStaffRequest` and later by the sign-up and email-change requests. `FirstAdminInvitation` logs an error without the address and invites nobody. The same check goes into `invite-staff-dialog.ts`.
**Tests:** unit table (`x@b`, `x@localhost`, `x@example.`, `x@.com`, `x@example.com`, `x@mail.example.co.uk`); `StaffAccountControllerTest`; `FirstAdminInvitationIT`; dialog spec; sign-in with an existing undotted address still works.

### D4. Signing in while already signed in
**Source:** OI-C3. **Type:** permission-table change: CR-1, A1 and A2. This was expected to be a plain correction. It isn't: the approved table in `03-roles-permissions.md` says "— (already signed in)", so the contract and the table agree and the app differs from both.

| Option | For | Against |
|---|---|---|
| **A. Allow it, as built (recommended)** | Works when a second tab or a shared computer still holds someone's session. It grants nothing without the other account's password, and the session id changes | The table and contract must change |
| B. Refuse with 403 | No document changes | New refusal, message and tests. People on a shared computer meet an error they can't explain |

The sign-in page still sends signed-in people to their home page (`navigation.md` §3); that doesn't change.

**Carried by:** 1a-fix. **Compatible:** yes, nothing changes in the running app.

`docs/spec/03-roles-permissions.md`, line 20. Old:
```
| Session × sign in | ✓ | — (already signed in) | — (already signed in) | — (already signed in) | FR-15..17 |
```
New:
```
| Session × sign in | ✓ | ✓ (replaces the current session) | ✓ (replaces the current session) | ✓ (replaces the current session) | FR-15..17 |
```
`docs/design/api/openapi.yaml`, `login`, line 59. Old:
```yaml
      x-roles: [VISITOR]
```
New:
```yaml
      x-roles: [VISITOR, CUSTOMER, TEACHER, ADMIN]
```
`signUp` (line 128) has the same old text and does **not** change.
**Tests:** remove the `NOT_REFUSED` exception from `AuthorizationNegativeIT`; add a test that a second sign-in gives a new session for the new person.

## 3. Corrections that need no decision

All need A2 only. "Built" means the app already works this way.

| # | Source | Correction | Compatible | Carried by |
|---|---|---|---|---|
| K1 | OI-C1 | The 429 answer also covers a sign-in that waited 10 seconds | Yes, text | Built |
| K2 | OI-C13, 1a gap 2 | 503 "busy" for writes that wait too long for an account row | Yes: 503 replaces a 500 | 1a-fix |
| K3 | OI-C14 | Role change refused for people who are not active | Yes, text | Built |
| K4 | OI-C15 | How the CSRF cookie is issued | Yes, text | Built |
| K5 | OI-C4, OI-C5, OI-C12 | SCR-07: no name, one expired text, lost answer, all link states | Yes, text | Built |
| K6 | OI-C8 | SCR-06: help when no email arrives; the real limit message | Yes, text | Built |
| K7 | OI-C6, C7, C9, C10, C11, C12, C14, OI-B12 | SCR-15 as built | Yes, text | Built; class link in 1b |
| K8 | OI-D2, 1a gap 3 | SCR-12: 5-minute steps, description length, native controls | Yes, text | Built |
| K9 | dev-plan C-1 | Link tokens written as `#token=` in the page specs | Yes, text | Built (0a); 2a for SCR-05 |
| K10 | 1a report | Malformed class ids answer 404 | Yes, text | Built |
| K11 | 1a gap 4 | Page numbers that are too large answer 400 | Yes | Schedule built; staff list 1a-fix |
| K12 | 1a report | `classes` may use the class lock too | Yes, text | Built |
| K13 | Found while writing this | SCR-04 lacks two messages the app shows | Yes, text | Built |

"Built" items need no new code or tests. Their existing tests keep passing, because `ContractConformanceIT` doesn't compare descriptions or error answers.

## 4. Exact text of the corrections

### K1. The 429 answer (OI-C1)
`openapi.yaml`, line 1544. Old:
```yaml
      description: 429 rate-limited (per-IP limits, NFR-12)
```
New:
```yaml
      description: >-
        429 rate-limited: a per-IP limit (NFR-12), or, for login only, a sign-in that waited 10 seconds for
        one of its address's five places (Retry-After 1, ADR-007)
```

### K2. 503 busy (OI-C13, 1a gap 2)
`openapi.yaml`, line 1553. Old:
```yaml
      description: 503 busy; the class was locked by other requests for too long (ADR-001); retry shortly
```
New:
```yaml
      description: >-
        503 busy; other requests held a record this one needs for too long (ADR-001). Nothing was saved;
        retry shortly
```
Add this answer as the last response of each operation in the table:
```yaml
        '503':
          $ref: '#/components/responses/Busy'
```

| Operation | Insert after line | State |
|---|---|---|
| `login` | 84 | Built, answers 500 today |
| `setPasswordWithLink` | 307 | Built, answers 500 today |
| `createClass` | 857 | Built, answers 500 today |
| `inviteStaff` | 1311 | Built, answers 500 today |
| `changeStaffRole` | 1380 | Built, answers 500 today |
| `deactivateStaff` | 1408 | Built, answers 500 today |
| `signUp`, `confirmEmail`, `resendEmailConfirmation` | 154, 222, 252 | 2a |
| `markAttendance` | 1191 | 3c |
| `updateMyProfile` | 454 | 4a |
| `changePassword`, `requestEmailChange` | 332, 481 | 4b |

The operations not built yet also lock or write an account or booking row. Adding them now avoids another contract change.

`ADR-001-seat-allocation-concurrency.md`, part of line 16. Old:
```
after that the API answers 503 `busy` with `Retry-After: 2`. Commands are safe to rerun because each re-reads state under the lock.
```
New:
```
after that the API answers 503 `busy` with `Retry-After: 2`. Commands are safe to rerun because each re-reads state under the lock. Commands that lock only account rows (sign-in, staff accounts, password links, creating a class) are not rerun: three waits of 3 s would hold the request for 9 s, so they answer 503 after the first.
```
**Code:** one handler in `ApiExceptionHandler` for Spring's `PessimisticLockingFailureException`, the type its documentation recommends handling. ⚠️ The test must confirm that a PostgreSQL lock timeout arrives as that type. `TransactionRetry` stays in 2b. The web app needs no change: it already treats a 503 as "outcome unknown" and reads back.
**Tests:** `AccountLockingIT` expects 503, `busy` and `Retry-After` where it expects 500 today; the same for `createClass`; a sign-in that ends in 503 counts as no failure.

### K3. Role change refused (OI-C14)
`openapi.yaml`, line 1345. Old:
```yaml
      description: A change that would leave no Active admin answers 422 last-admin (FR-80, RULE-20).
```
New:
```yaml
      description: >-
        A change that would leave no Active admin answers 422 last-admin (FR-80, RULE-20). A new role for an
        Invited or Deactivated account answers 422 role-change-not-allowed.
```
Line 2553. Old:
```yaml
            busy, internal-error. Auth: invalid-credentials, sign-in-locked, email-in-use, link-expired,
```
New (`conflict` is also answered today and was missing):
```yaml
            busy, conflict, internal-error. Auth: invalid-credentials, sign-in-locked, email-in-use, link-expired,
```
Line 2559. Old:
```yaml
            teaches-upcoming-classes.
```
New:
```yaml
            teaches-upcoming-classes, role-change-not-allowed.
```

### K4. CSRF (OI-C15)
`architecture.md`, line 131. Old:
```
- **CSRF:** Spring Security 7 `csrf.spa()` with the pack's repository bean. The SPA reads `XSRF-TOKEN` and sends `X-XSRF-TOKEN` on every state-changing request. The token is rotated at sign-in and sign-out. Login, sign-up and the link endpoints are CSRF-protected too (login-CSRF).
```
New:
```
- **CSRF:** a double-submit cookie with the pack's repository bean. Only `GET /auth/csrf` issues the `XSRF-TOKEN` cookie. Spring Security's `csrf.spa()` preset is not used: it loads the token on every request, so any response could issue a cookie, and parallel first requests got different tokens. The SPA reads `XSRF-TOKEN` and sends `X-XSRF-TOKEN` on every state-changing request. Sign-in and sign-out clear the cookie and the SPA fetches a new one. Login, sign-up and the link endpoints are CSRF-protected too (login-CSRF).
```
Part of line 298. Old:
```
Pack session + `csrf.spa()`; 60 m timeout;
```
New:
```
Pack session + double-submit CSRF cookie (§4.1); 60 m timeout;
```
`openapi.yaml`, line 1418. Old:
```yaml
        XSRF-TOKEN cookie (Spring Security SPA CSRF).
```
New:
```yaml
        XSRF-TOKEN cookie, which only GET /auth/csrf issues.
```

### K5. SCR-07 set password (OI-C4, OI-C5, OI-C12)
Part of line 6. Old:
```
"Welcome, Mira. Choose a password to finish setting up your account."
```
New:
```
"Welcome. Choose a password to finish setting up your account."
```
Part of line 20. Old:
```
Staff invite: "This link has expired. Ask the studio owner to send a new one." For the first admin: "Ask the person who runs the system for a new one" (AC-01.3 wording; shown when the account is the first admin).
```
New:
```
Staff invite, first admin included: "This link has expired. Ask the studio owner or the person who runs the system for a new one." (AC-01.3; the link check doesn't say which of the two it is).
```
Lines 21–22. Old:
```
- **Used (AC-06.5):** "This link no longer works. It can only be used once." [Ask for a new link].
- **Error:** summary + inline; server: "We couldn't save your password. Nothing was changed. Try again."
```
New:
```
- **Used (AC-06.5):** "This link no longer works. It can only be used once. If you've already set your password, sign in." [Ask for a new link] [Go to sign in].
- **Replaced:** "This link has been replaced. A newer link was sent to you. Use the most recent email."
- **Not valid** (also every link of a deactivated account): "This link isn't valid. Check that you opened the whole link from the email. Still stuck? Call the studio on (212) 555-0147."
- **Link check failed:** "We couldn't check your link. Nothing was changed. Try again in a moment." [Try again].
- **Error:** summary + inline; server: "We couldn't save your password. Nothing was changed. Try again." Shown only when the link is known to be unused.
- **Answer lost** (no answer or a server error after "Set password"): the page checks the link again. Used: "Your password may already be changed. Try signing in. If that doesn't work, ask for a new link." [Sign in] [Ask for a new link]; staff links say "ask the studio owner for a new link" and have no second action. Still unused: the error above. Check fails too: "We couldn't confirm whether your password was saved. Try signing in. If that doesn't work, try again."
```

### K6. SCR-06 forgot password (OI-C8)
Two parts of line 16. Old:
```
Check your spam folder if it doesn't arrive." and [Back to sign in].
```
New:
```
Check your spam folder if it doesn't arrive.", then "Still nothing? Check the address and try again, or call the studio on (212) 555-0147." ("try again" returns to the form with the address kept) and [Back to sign in].
```
Old:
```
Rate limit message: "Too many requests. Try again in 15 minutes."
```
New:
```
Rate limit message (per connection only): "Too many requests. Try again in {n} minutes.", with the server's wait or 15 if it gives none. More than 5 requests for one address in an hour get the normal confirmation and send no email (FR-20, NFR-12).
```

### K7. SCR-15 staff accounts (OI-C6, C7, C9 to C12, C14, OI-B12)
Line 10. Old:
```
Jo Park        jo@example.com     Teacher   ● Invited (link expires Wed 6 Jan, 9:00 AM EST)  Send a new link | Deactivate
```
New:
```
Jo Park        jo@example.com     Teacher   ● Invited        Deactivate
                                            Link expired? Deactivate this account and invite them again.
```
Part of line 17. Old:
```
**Change role:** radio Teacher/Admin; primary **Save role**; refused
```
New:
```
**Change role** (active people only; the server refuses it for others): radio Teacher/Admin with a line under it: "Current role: {role}. Admins can also manage staff accounts."; when Admin is chosen, "{name} will be able to manage staff accounts the next time they open a page."; when Teacher is chosen, "{name} will no longer be able to manage staff accounts." (for yourself: "You will no longer be able to manage staff accounts, and you will leave this page."). Primary **Save role**; refused with the reason and "Close" only
```
Two parts of line 18. Old:
```
She will be signed out and can't sign in again. Her email address and password are erased. Her name stays on past classes. This can't be undone."
```
New:
```
Mira Chen will be signed out and can't sign in again. Their email address and password are erased. Their name stays on past classes. This can't be undone." For an invited person: "Jo Park's invitation stops working: they can't set a password or sign in. Their email address is erased. This can't be undone."
```
Old:
```
(AC-04.3, with a link to those classes)
```
New:
```
(AC-04.3; with the link "See classes" to `/office/classes` from increment 1b, and "Close" as the only button, because trying again can't help)
```
Line 23. Old:
```
| Change role, Send a new link, Deactivate | admin | per dialogs; own row: Deactivate absent, with text "(you)" |
```
New:
```
| Change role (active people), Deactivate (active and invited people) | admin | per dialogs; own row: Deactivate absent, with text "(you)" |
```
Line 28. Old:
```
- **Populated:** as wireframe.
```
New:
```
- **Populated:** as wireframe. While the whole list fits on one page (50 people), deactivated people come last and are counted apart ("5 people, 1 deactivated"); with more, the server's order and total are shown.
- **Answer lost** (no answer or a server error after an action): the page reads the account or list again and reports what it finds. If it can't tell: "We couldn't confirm whether {name} was deactivated. Check the list before you try again."; "We couldn't confirm whether {name} is now {an admin or a teacher}. Check the role before you try again."; "We couldn't confirm whether the invitation to {email} was sent. Check the list before you try again." An invitation found this way: "{email} already has an invitation. If the email doesn't arrive, deactivate the account and invite them again."
```
Line 32. Old:
```
OI-10: "Send a new link" is not in a story but is needed for Invited and expired invitations (AC-01.3 flow for non-first admins). Proposed; confirm with the spec owner.
```
New:
```
OI-10, settled: no "Send a new link" in this release (dev-plan §11, C-3). An expired invitation is deactivated and sent again.
```
**Code (1b):** the link in `deactivate-staff-dialog.ts`. **Tests:** dialog spec; the AC-04.3 E2E follows the link.

### K8. SCR-12 class form (OI-D2, 1a gap 3)
Part of line 17. Old:
```
`mat-form-field` (outline), datepicker, time select, `mat-select` for teacher/length, info banner
```
New:
```
`mat-form-field` (outline) with native date, time and select controls, info banner
```
Part of line 22. Old:
```
| Description | textarea | yes | up to 1,000; help
```
New:
```
| Description | textarea | yes | 10 to 1,000 characters; help
```
Part of line 25. Old:
```
| Start time | time (15-min steps, 12-hour) | yes | nonexistent:
```
New:
```
| Start time | native time input, 5-minute steps (field rules) | yes | other minutes: "Start times go in 5-minute steps, for example 6:30 PM or 6:35 PM"; nonexistent:
```
Line 26. Old:
```
| Length | select 30 min to 8 h in 15-min steps | yes | range message "Length must be between 30 minutes and 8 hours" ⚠️ range follows RULE-13 (check the exact limits there; AC-08.3 says 20 minutes is refused) |
```
New:
```
| Length | native select, 30 minutes to 8 hours in 15-minute steps (RULE-13) | yes | the list holds only allowed lengths, so the range is help text: "30 minutes to 8 hours." The server refuses anything else (AC-08.3) |
```
Part of line 42. Old:
```
datepicker has typed-entry alternative; time select is native for reliability.
```
New:
```
date, time and select controls are native, so they can be typed and work with every input method.
```

### K9. Link tokens in the page specs (dev-plan C-1)
C-1 was settled at A2, but these lines were not updated. Old and new:

| File, line | Old | New |
|---|---|---|
| `SCR-05-confirm-email.md`, 2 | `/confirm-email?token=…` | `/confirm-email#token=…` |
| `SCR-07-set-password.md`, 2 | `/set-password?token=…` | `/set-password#token=…` |
| `navigation.md`, 15 | `/confirm-email?token=` | `/confirm-email#token=` |
| `navigation.md`, 17 | `/set-password?token=` | `/set-password#token=` |

### K10. Malformed class ids
`openapi.yaml`, lines 383–384. Old:
```yaml
        Visible while the class exists (including after it started, for links from My bookings); unknown or
        deleted ids answer 404 not-found (AC-10.3).
```
New:
```yaml
        Visible while the class exists (including after it started, for links from My bookings); unknown,
        deleted or malformed ids answer 404 not-found (AC-10.3).
```

### K11. Page numbers that are too large (1a gap 4)
`openapi.yaml`, lines 1448–1454. Old:
```yaml
    Page:
      name: page
      in: query
      schema:
        type: integer
        minimum: 0
        default: 0
```
New:
```yaml
    Page:
      name: page
      in: query
      description: Zero-based. A page whose offset (page times size) exceeds 2147483647 answers 400
      schema:
        type: integer
        minimum: 0
        default: 0
```
**Code (1a-fix):** move the check in `ClassController` to a shared place and use it in `listStaffAccounts` too. The report read this case in the code and did not test it ⚠️, so the test comes first.

### K12. Who may take the class lock
`architecture.md`, line 104. Old:
```
- One extra ArchUnit rule for this app: only the `booking` module may call `ClassLocks.lockForSeatChange` or implement `ClassSeatHooks`, so seat-changing code can't appear elsewhere.
```
New:
```
- One extra ArchUnit rule for this app: only the `booking` and `classes` modules may use `ClassLocks` and `ClassSeatHooks`, so seat-changing code can't appear elsewhere. `classes` needs them because its own commands (edit, capacity, cancel) take the class lock (§5) and it holds the port's no-op.
```
`dev-plan.md`, line 332. Old:
```
- ArchUnit rule: only `booking` locks seats.
```
New:
```
- ArchUnit rule: only `booking` and `classes` use the class lock (in place since 1a).
```

### K13. Two sign-in messages
`SCR-04-sign-in.md`, new line after line 29:
```
- **Too many requests:** "Too many attempts from your connection. Try again in a few minutes." If other sign-ins for the same address are still being checked: "We're still checking another sign-in for this address. Try again in a moment."
```

### Contract version
`openapi.yaml`, line 4: `version: 0.1.0` becomes `version: 0.2.0`. New lines after line 17 (leave out what is not accepted):
```yaml
    0.2.0 (change proposal 1, CR-1) ClassSummary gains priceUsd and promotionCutoff; 503 busy on writes that
    wait for a locked row; login lists every role; a password set by link ends a sign-in block; NewEmail for
    stored addresses (narrower input on inviteStaff); descriptions corrected.
```

## 5. Scope check

**Nothing here changes the client's scope.** No feature in the proposal's §2 is added or removed, and nothing on its out-of-scope list or in SRS §7 is touched.

| Item | Classification | Why |
|---|---|---|
| D1 | Design correction | The approved SCR-01 already asks for it; the contract missed it |
| D2, D3 | Change request, no new scope | They change approved behaviour (FR-17, the email rule) |
| D4 | Change request, no new scope | It changes an approved permission |
| K1 to K13 | Design corrections | No requirement or acceptance criterion changes |

**Steps**
1. The owner answers D1 to D4.
2. If D2, D3 or D4 is accepted, the orchestrator writes `docs/client/changes/CR-1.md` from section 2, and the owner records `/factory-approve studio-booking CR-1`.
3. After 1a is merged, the edits are made in one commit; `open-issues.md` is updated with it.
4. The contract is linted, the client regenerated, and the spec and design critics check the difference.
5. The owner re-approves A1 (if needed) and A2, each shown with its difference.
6. The 1a-fix code follows, then 1b.

**A gap in the approval check:** A1's record covers `SRS.md`, `03-roles-permissions.md` and `04-user-stories.md`, but not `02-requirements.md`, where the requirement text lives. A2's record leaves out the ADRs. Edits to those files don't end an approval by themselves, so the difference shown at step 5 must include them. For D3 alone, the SRS version line must change too, or A1 would still look valid.

## 6. Estimate

Factory sessions, same method as the dev-plan (E = (O + 4M + P) / 6). All figures are judgement ⚠️.

| Work | O | M | P | Expected |
|---|---|---|---|---|
| Document edits, lint, client, critic check | 0.10 | 0.15 | 0.30 | 0.17 |
| D1 | 0.05 | 0.10 | 0.20 | 0.11 |
| D2 | 0.10 | 0.15 | 0.30 | 0.17 |
| D3 | 0.03 | 0.05 | 0.10 | 0.06 |
| D4 | 0.01 | 0.02 | 0.05 | 0.02 |
| K2 (503) | 0.05 | 0.10 | 0.25 | 0.12 |
| K7 class link and K11 staff list | 0.02 | 0.05 | 0.10 | 0.05 |
| **Total** | **0.36** | **0.62** | **1.30** | **0.69** |

Without D2 to D4 it is about 0.45. The table leaves out one review pass; the final total, sizes and placement are in "After the critics".

## 7. Left out, and why

| Item | Why |
|---|---|
| Returning the person's name with a valid staff link (OI-C4) | It would show a name to anyone holding a forwarded link, before sign-in. The welcome text works without it (K5) |
| Telling first-admin and staff links apart (OI-C5) | It would tell the link holder more about the account, to save half a sentence (K5) |
| Invitation expiry in `StaffAccount` (OI-C6) | The help text covers it, for a studio with 2 staff. Worth adding if "Send a new link" is ever wanted |
| Sorting and counting staff by status (OI-C11) | The list shows 50 people per page, and even ten times today's volume is 20 staff |
| "Send a new link" for staff invitations | A new story and endpoint, decided against at A2 (C-3) |
| A teacher filter on the class list, for OI-C9 | The plain class list is enough at about 15 classes a week |
| Automatic retries for account commands | See K2: the person would wait up to 9 seconds |
| 429 on every operation | nginx can answer it on any path. It is infrastructure, and the web app handles it generally |
| "See class" instead of "Book a seat"; "Create class" opening the public page; header links (OI-D1, OI-D3, OI-D4) | Temporary states of the build order; the specs describe the finished app. Tracked for 1b, 2a, 2b and 2c |
| Teacher biography and "Good to know" sentences (OI-D5) | Content for the owner to approve, not a contract or design change |
| `robots.txt` (1a point 5) | Already fixed on the 1a branch; the documents were right |
| Other OI-B items and DI items | Build work with their own increments; none changes an approved document |

**For the 2a builder, no change proposed:** the permission table and the contract both refuse `signUp` to anyone signed in, and `confirmEmail` and `resendEmailConfirmation` to staff. Architecture §4.2 lists these paths as `permitAll`, which alone would let them through. 2a must add the refusal, or `AuthorizationNegativeIT` fails.

## Sources
Accessed 2026-12-22.
- OWASP, Authentication Cheat Sheet, account lockout: https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html
- NIST SP 800-63B-4, §3.2.2: https://pages.nist.gov/800-63-4/sp800-63b.html
- Spring Framework, `PessimisticLockingFailureException`: https://docs.spring.io/spring-framework/docs/current/javadoc-api/org/springframework/dao/PessimisticLockingFailureException.html
- Spring Framework, transaction-bound events: https://docs.spring.io/spring-framework/reference/data-access/transaction/event.html

## Added 2026-12-22: the year on schedule rows (OI-D6)

- **Conflict:** AC-09.1 (A1) says a schedule row shows "Tue 12 Jan 2027, 6:30 PM EST". The approved prototype and SCR-01 (A2, later) show day, month and weekday without the year.
- **Built:** as designed; the year is in the row's text for screen readers and on the class page.
- **Recommendation:** keep the design and change AC-09.1 to "Tue 12 Jan, 6:30 PM EST" for the visible row, with the year available to assistive technology. Needs A1, together with D2 to D4.

## Added 2026-12-22: apostrophes in AC-08.7

- AC-08.7 quotes "This time doesn't exist on ..." with a straight apostrophe; every other message shown to people uses a typographic one. Correction without a choice: use "doesn’t" in AC-08.7, the server message and its tests, together with the A1 changes above.

## Added 2026-12-22: AC-04.3 wording (OI-B19)

- Correction without a choice: AC-04.3 quotes "Mira teaches 1 upcoming class. ..."; the app uses the full name, because two members of staff can share a first name. Change the AC to "Mira Chen teaches 1 upcoming class. Reassign or cancel it first."

## After the critics (2026-12-23)

Source: `.factory/reports/design-critic-cp1.md` (pass with findings). All findings are applied in the design files. The sections above keep their original text; this list says what changed.

| Topic | Now |
|---|---|
| Placement | The D2 code (with staff accounts), and D3 for staff invitations and the first admin, move into 1a-fix. AC-06.7 stays tagged in 2a and is repeated there with a customer, so `slice-scope.yaml` doesn't change. Sign-up (2a) and email change (4b) keep their part of D3 |
| Sizes | 1a-fix about 0.5 plus its review, 1b about 1.0, 2a about 0.87. No split is needed |
| Cost | The work in §6 (0.69) plus one review pass (0.05 / 0.10 / 0.20, expected 0.11): O 0.41, M 0.72, P 1.50, expected about 0.80. Total about 19.9 |
| SCR-04 | The form and submit stay enabled during a lock; the server decides. The spec notes that an Unconfirmed customer gets no reset link |
| `NewEmail` | ASCII characters only; see below. The pattern in D3 above is replaced |
| SCR-12, SCR-02, `_shared.md`, `navigation.md` | OI-D7 to OI-D11 are written in as built: lost answer, previews, help text, entries kept after a session ends |
| SCR-05 | The resend limit follows the rule of SCR-06 (K6) |
| K2 | ADR-001 names every command that isn't rerun, and why nothing else answers 503. The web app doesn't resend on its own |
| K11 | The shared page check also covers `listStaffClasses` (1b), `listMyBookingItems` (2c) and `getClassWaitlist` (3c) |
| Email change (4b) | Confirming it supersedes open password-reset links (ADR-004) |
| Merging | The contract edit and the D1 code merge in the same PR |
| Wording | ADR-007 (early end of a lock) and architecture.md (CSRF, two places) agree with §9.3 and §4.1 |

**Why non-ASCII addresses are refused, not converted.** The critic suggested storing a Unicode domain in its punycode form. The only converter in the stack is Java's `java.net.IDN`, which follows RFC 3490 and Unicode 3.2. Current software follows newer rules, and for a few characters, such as ß, the two give different domains. An invitation or reset link could then go to someone else's domain. A newer converter would be a new library for a case the studio may never meet. So only ASCII is accepted; a person with such a domain can enter its `xn--` form. Sign-in and reset need no conversion.

Sources, accessed 2026-12-23: https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/net/IDN.html and https://www.unicode.org/reports/tr46/ (deviation characters).
