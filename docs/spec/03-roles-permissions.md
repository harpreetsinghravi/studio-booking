# Roles and permissions: Studio Booking

`✓` allowed · `own` only their own records (object-level check + authz-negative AC) · `—` denied

Roles (Q-08, answered 2026-12-21):
- **ROLE-visitor**: anyone not signed in.
- **ROLE-customer**: an adult with a customer account. Someone who has signed up but not yet chosen a password through the emailed link can't sign in (RULE-19).
- **ROLE-teacher**: studio staff who teach; runs classes, rosters, attendance and bookings for customers.
- **ROLE-admin**: the studio owner; everything a teacher can do plus staff-account management.

The operator (factory owner) has no in-app role: they set the first admin's email in configuration (FR-73) and run the system outside the app (PA-02). Scheduled jobs (waitlist closure, retention, inactivity) act as "system" in the audit trail (NFR-14). One email address belongs to one account only, so a person is either a customer or staff, never both (ASSUMPTION-04).

| Capability (resource × action) | ROLE-visitor | ROLE-customer | ROLE-teacher | ROLE-admin | Rules / FRs |
|---|---|---|---|---|---|
| Schedule × view | ✓ | ✓ | ✓ | ✓ | FR-01..07 |
| Class details × view | ✓ | ✓ | ✓ | ✓ | FR-05 |
| Legal pages × view | ✓ | ✓ | ✓ | ✓ | FR-08 |
| Customer account × sign up | ✓ | — | — | — | FR-09..11 |
| Customer account × choose the first password by email link | ✓ (link holder) | ✓ (link holder) | ✓ (link holder) | ✓ (link holder) | FR-12 |
| Customer account × ask for a new link with an old one | ✓ (link holder) | ✓ (link holder) | — | — | FR-13, FR-14 |
| Session × sign in | ✓ | ✓ (replaces the current session) | ✓ (replaces the current session) | ✓ (replaces the current session) | FR-15..17 |
| Session × sign out | — | own | own | own | FR-18 |
| Password × reset by email link | ✓ | ✓ | ✓ | ✓ | FR-20..21 |
| Password × change | — | own | own | own | FR-25 |
| Customer account × view and edit name, phone | — | own | — | — | FR-23 |
| Customer account × change email | — | own | — | — | FR-24 |
| Customer account × download data | — | own | — | — | FR-82 |
| Customer account × close | — | own | — | — | FR-83..85 |
| Booking × create for self | — | own | — | — | FR-26..32, RULE-19 |
| Booking × create for a customer | — | — | ✓ | ✓ | FR-72, RULE-16 |
| Booking × view | — | own | ✓ (roster) | ✓ (roster) | FR-33..35, FR-67 |
| Booking × cancel (customer, until cancel-by) | — | own | — | — | FR-37..38, RULE-04 |
| Booking × cancel for a customer (until class start) | — | — | ✓ | ✓ | FR-39, RULE-05 |
| Waitlist entry × join for self | — | own | — | — | FR-40..42 |
| Waitlist entry × join for a customer | — | — | ✓ | ✓ | FR-72, RULE-16 |
| Waitlist entry × leave | — | own | — (ASSUMPTION-26) | — (ASSUMPTION-26) | FR-43 |
| Waitlist entry × view (position) | — | own | ✓ (roster) | ✓ (roster) | FR-33, FR-68 |
| Customer × search by name/email (max 10 results) | — | — | ✓ | ✓ | FR-71, FR-90 |
| Customer × list all / export | — | — | — | — | FR-90 |
| Class × create, copy | — | — | ✓ | ✓ | FR-54..56, FR-64 |
| Class × edit title, description, teacher, price | — | — | ✓ | ✓ | FR-58 |
| Class × edit start, duration (no bookings or entries) | — | — | ✓ | ✓ | FR-59..60 |
| Class × change capacity | — | — | ✓ | ✓ | FR-61..62 |
| Class × cancel | — | — | ✓ | ✓ | FR-63 |
| Class × delete (never booked) | — | — | ✓ | ✓ | FR-65..66 |
| Class list (back office) × view | — | — | ✓ | ✓ | FR-57 |
| Roster and waitlist × view | — | — | ✓ | ✓ | FR-67..68 |
| Attendance mark × set, change (start to +7 days) | — | — | ✓ | ✓ | FR-69..70 |
| Attendance mark × view | — | own (history, download) | ✓ | ✓ | FR-34, FR-82 |
| Staff account × create (invite) | — | — | — | ✓ | FR-74..76 |
| Staff account × view list | — | — | — | ✓ | FR-74 |
| Staff account × change role | — | — | — | ✓ | FR-79..80 |
| Staff account × deactivate | — | — | — | ✓ (not self, not last admin) | FR-77..78 |

## Authorisation-negative tests required (NFR-13)
Every `own` cell: another customer's record answers "not found" (FR-35). Every staff-only cell: a visitor is sent to sign-in and a customer is refused (FR-81). Every admin-only cell: a teacher is refused (FR-81). Each is an AC in `04-user-stories.md` (US-02, US-03, US-04, US-05, US-08, US-11, US-12, US-13, US-14, US-18, US-20, US-21, US-22, US-23, US-24, US-25, US-26, US-27, US-30, US-31, US-32, US-33, US-34, US-35, US-36, US-37). The Should stories' negatives were added in A1 fix round 1: AC-13.3 (class copy), AC-14.3 (class delete), AC-34.4 (change email, another customer's account), AC-35.3 (change password, another customer's account).
