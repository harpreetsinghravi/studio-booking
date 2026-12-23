# ADR-004: One accounts table for customers and staff; staff invited by link; sessions checked against the account on every request

- **Status:** accepted
- **Date:** 2026-12-21
- **Requirements:** FR-09..FR-25, FR-73..FR-81, FR-84, FR-90; RULE-19, RULE-20; NFR-10, NFR-11, NFR-13; ASSUMPTION-04, ASSUMPTION-21, ASSUMPTION-22, ASSUMPTION-28; stack decision §4 (auth kept, user-admin kept and adapted)

## Context
- The pack's `auth` module gives JSON session login, SPA CSRF, a password blocklist, an authentication provider that hides account state, and `GET /auth/me`. The `user-admin` module gives the `users` + `user_roles` tables (roles ADMIN/USER, statuses ACTIVE/LOCKED/DISABLED), an admin-set initial password, a searchable list of *all* users, ETags, and a bootstrap admin created from an email plus a password held in environment variables.
- This app needs:
  - one email per account across customers and staff (FR-11, FR-76);
  - roles CUSTOMER, TEACHER and ADMIN, one per person;
  - customers who sign themselves up and choose a password through the emailed link (Unconfirmed → Active; changed by CR-2);
  - staff who are invited with a 72-hour set-password link, never an admin-set password (FR-74);
  - a first admin invited from configuration on each start while no Active admin exists (FR-73);
  - permanent deactivation that erases email and password (FR-77);
  - no customer list for staff (FR-90);
  - "end all of that user's sessions" on password reset, deactivation, closure and password change (FR-21, FR-25, FR-77, FR-84);
  - a role change that takes effect from the next request (FR-79).
- Sessions: 60 min idle, 12 h absolute (NFR-11). The template's session store is the servlet container's in-memory store (no Spring Session), and its idle timeout is 30 min.

## Decision
1. **One `accounts` table** (module `accounts`, renamed from the template's `users`). It has a single `role` column (`CUSTOMER`, `TEACHER`, `ADMIN`) and a `status` whose allowed values depend on the role, enforced by CHECK: customers are `UNCONFIRMED` or `ACTIVE`; staff are `INVITED`, `ACTIVE` or `DEACTIVATED`. "Warned" is an Active customer with `deletion_due_at` set; "Closed" and "Deleted" accounts no longer exist as rows (ADR-006). `user_roles` is dropped. `uq_accounts_email` (stored lower-case) makes the email unique across customers and staff in the database.
   - A trigger forbids changing `role` between CUSTOMER and a staff role, so no code path can turn a customer into staff (threat E-1 in `architecture.md`).
2. **The user-admin module becomes `staff`** (admin-only): list and search **staff only** (`role IN ('TEACHER','ADMIN')` is hard-coded in the query, never a client filter); invite; change role (If-Match); deactivate. The template's create/edit DTOs, paging, ETags, `UserSpecifications` and tests are the starting point; `initialPassword` and the free `status` edit are removed.
   - RULE-20 is checked with every Active admin row locked (`SELECT … WHERE role = 'ADMIN' AND status = 'ACTIVE' FOR UPDATE`), so two admins cannot demote or deactivate each other at the same moment and leave none.
   - FR-78 ("teaches an upcoming class") is answered by the `classes` module's public `TeachingSchedule.countUpcomingScheduled(staffId)`. `staff` depends on `classes`, never the other way round.
3. **Link tokens** (`account_tokens`) for the purposes `CONFIRM_EMAIL` (24 h), `RESET_PASSWORD` (60 min), `SET_PASSWORD` (72 h) and `CHANGE_EMAIL` (24 h, Should):
   - 32 random bytes from `SecureRandom`, sent base64url in the **URL fragment** (`/set-password#token=…`), so the token never reaches a server log or a `Referer`. Only the SHA-256 hash is stored.
   - Single-use (`consumed_at`). Issuing a new token sets `superseded_at` on that account's open tokens of the same purpose. Confirming `CHANGE_EMAIL` also supersedes the account's open `RESET_PASSWORD` links, so a link in the old mailbox can no longer set the password or end a sign-in lock on the new address (change proposal 1; built in 4b).
   - Setting a password by link and changing it while signed in both supersede the account's open `CHANGE_EMAIL` links, so a change that a stranger started can't be confirmed afterwards (change proposal 2; built in 4b).
   - `POST /auth/link-checks` tells the SPA whether a link is valid, expired, used or superseded before the form is shown (AC-01.3, AC-06.4, AC-06.5, AC-16.2..16.4). It changes nothing.
   - **For a VALID password link only,** the answer also carries the account's email address, so the page can show whom the password is for and a password manager can save it with a user name (CR-2). This tells the holder nothing they couldn't get anyway: the link was sent to that address, and it already lets them set the password. Without a valid token there is no address: INVALID, expired, used and replaced links and `CHANGE_EMAIL` links answer without it. The token and the address are read in one query, so a link to an old mailbox can't show an address changed in between (a confirmed change also supersedes open reset links, above). The address is never logged (NFR-16).
4. **First admin (FR-73)** replaces the template's `BootstrapAdmin`. `APP_ADMIN_EMAIL` only; the password variable is removed. On `ApplicationReadyEvent`, if no Active admin exists: create an Invited ADMIN for that email, or reuse it if it exists as Invited, then issue a fresh SET_PASSWORD link. An Unconfirmed customer account with that email gives way (point 9). If the email belongs to an Active customer or an Active or Deactivated staff account, log an error with no PII and do nothing, because that is an operator mistake and must not escalate an account. E2E and k6 get their admin by reading the set-password email from Mailpit's API (ADR-005), so no password is ever held in the environment.
5. **Per-request account check (session epoch).** The principal stores `accountId`, `sessionEpoch` and `authenticatedAt`. An `AccountSessionFilter` after the security context filter loads the account by id on every authenticated request (one primary-key lookup) and logs out with 401 `session-ended` if:
   - the account is gone or not Active (CR-2: an Unconfirmed customer holds no session either);
   - `accounts.session_epoch` ≠ the principal's epoch;
   - `now − authenticatedAt > 12 h` (NFR-11 absolute limit).
   Otherwise it **rebuilds the authorities from the current role** (FR-79 "from the next request"). Ending all sessions is `session_epoch = session_epoch + 1`. For a password change (FR-25) the current session is re-issued with the new epoch, so only the *other* sessions end. The idle timeout is `server.servlet.session.timeout: 60m`.
6. **Authorities:** CUSTOMER → `ROLE_CUSTOMER`; TEACHER → `ROLE_TEACHER`, `ROLE_STAFF`; ADMIN → `ROLE_ADMIN`, `ROLE_STAFF`. URL rules: `/api/v1/me/**` CUSTOMER, `/api/v1/staff/**` STAFF, `/api/v1/admin/**` ADMIN. Service methods repeat the rule with `@PreAuthorize`, and `/me` queries are always scoped to the principal (FR-35).
7. **Sign-in eligibility (FR-15):** Active customers and Active staff. All other cases, unknown emails included, give the same `invalid-credentials` answer after a dummy hash comparison (template behaviour). Lockout and IP limits are covered by ADR-007.
8. **No credential before the mailbox is proven (CR-2).** An Unconfirmed account has no password hash; a CHECK enforces it. The `CONFIRM_EMAIL` link opens the set-password form, and `password-sets` stores the hash and activates the account in one transaction. No emailed link takes effect on page load, because mail scanners may open it. A new sign-up for an Unconfirmed address replaces its details and link under the account row lock. Rejected: keeping the password from sign-up and asking for it again on the confirm page (still stores a stranger's password, and the owner needs this flow anyway); a "Confirm" button alone (people press it); a "this wasn't me" link (depends on the person reading it). Source: OWASP Email Validation and Verification Cheat Sheet, "Prevent Account Pre-Hijacking".
   - Setting that password also confirms being 18 or older, agreeing to the terms and having read the privacy notice, because a stranger may have filled in the form. The page says so before the button, with both links, and `adult_confirmed_at` takes that time (FR-12).
9. **An Unconfirmed account never blocks an address (CR-2).** One component in `accounts`, `AddressClaims`, answers for every write that stores an address: *free* (no row), *unconfirmed* or *taken* (Active customer, any staff account → 409 `email-in-use`, or the operator error of point 4). It never locks an Active or staff row:
   1. Read the holder's status **without a lock**, as a plain value and not as an entity (a loaded entity would keep its old status in step 3). *Taken* → refuse; no row → free.
   2. Unconfirmed: lock it with `where email = ? and status = 'UNCONFIRMED' for update`. After a wait, PostgreSQL checks that condition again on the row as the other transaction left it.
   3. No row came back: the holder was activated or removed meanwhile. Read once more: *taken* → refuse, no row → free. Anything else counts as a lost race (below).

   What each write then does:
   - **Sign-up** keeps an unconfirmed row and replaces its details (point 8), so the earlier link can say "replaced".
   - **Staff invitation, first admin and confirming an email change** remove it: tokens go by cascade, unsent emails to it leave the outbox, and the delete is flushed before the insert or update (Hibernate would run inserts first). The row can't become staff, because the role trigger forbids it. An unconfirmed account holds no bookings and no session, so nothing else hangs on it.
   - An email change checks the address when it is asked for but removes nothing then: the person hasn't proven the mailbox yet. Only confirming the change does.
   - **Races.** Each write decides at READ COMMITTED, on an unconfirmed row it has locked or on a holder it only read:

     | At the same moment | First to commit | Result for the other |
     |---|---|---|
     | Invitation and use of the sign-up link | invitation | the account row and its token are gone: 422 `link-invalid` |
     | | use of the link | the account is Active: 409 `email-in-use` |
     | Invitation and sign-up, first or repeated | invitation | the address is staff: 409 `email-in-use` |
     | | sign-up | the invitation removes it; the sign-up was answered 201 and its link is invalid |
     | Two invitations, or two first sign-ups | either | second invitation 409; second sign-up replaces the first |
     | Confirming an email change and any of these | either | the same rules; the loser of a taken address gets 409 and keeps the old address |
     | Two admins inviting each other's address, or two customers asking for each other's address | either | 409 for both: the holder is Active, so neither waits for the other |

   - When there is no row to lock, the unique index `uq_accounts_email` decides. The loser runs the whole command once more in a new transaction and then sees the winner's row. If it loses again, it answers 503 `busy`; the first-admin start-up step logs an error instead, and the next start tries again.
   - **Lock order:** the caller's own account first, then the *Unconfirmed* holder of the address, never an Active or staff one. Whoever holds an Unconfirmed row asks for no further account lock, so these locks can't form a cycle. Locking the holder before knowing its status, as first proposed, could: two admins inviting each other's address would each hold their own row and wait for the other's.
   - **One exception:** the first-admin start-up step (point 4) locks the holder of its address, whatever its status, together with the Invited admins it may change, in one statement and in id order (`lockForFirstAdmin`). It takes no account lock after that, runs only while no Active admin exists, and no Invited admin can hold a lock on another account.
   - The comment in `AccountRepository` ("a transaction never takes a second account lock afterwards") is changed to this rule in the same commit.
   - Rejected: accepting the block as a risk (the 7 days start again with every sign-up, so a stranger could hold a teacher's address for good); turning the row into a staff account (the role trigger, and a stranger's name and phone would stay).

## Consequences
- Positive: cross-type email uniqueness, role/status validity and "staff never becomes customer" are database facts. Deactivation, closure, reset and role changes take effect on the very next request, with no session registry.
- Positive: no admin password ever passes through the environment or a log.
- Negative: one extra primary-key query per authenticated request (sub-millisecond at ≤ 3,000 accounts ⚠️, measured in G8).
- Negative: in-memory sessions end on API restart, so users sign in again. That is acceptable for the pilot; Spring Session JDBC is the pack's path if more than one instance is ever needed (spring-expertise security.md §4). The epoch check works unchanged with it.
- Neutral: the template's `failed_login_attempts`/`locked_until` columns are not carried over (ADR-007).

## Alternatives considered
- **Separate `customers` and `staff_accounts` tables:** cross-type email uniqueness would need a third table or a trigger, the sign-in lookup would need two queries, and the template's provider would change more. Rejected.
- **Keeping `user_roles` (a set of roles):** a person has exactly one role here (ASSUMPTION-04), and a set invites "customer + admin" by accident. Rejected.
- **Spring Security `SessionRegistry` plus `expireNow()`:** needs registration wired into the custom login controller and doesn't cover role reload or the 12 h limit. Rejected in favour of the epoch filter.
- **Admin-set initial password (template):** contradicts FR-74 and puts a password in another person's hands. Rejected.
