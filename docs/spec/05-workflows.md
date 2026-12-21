# Workflows: Studio Booking

One state diagram per stateful entity: allowed transitions, who may trigger each, side effects. Status names are the UI labels. Times are studio time; "now" is the server clock (NFR-06). Every status change records actor and time (NFR-14).

## Time cut-offs per class (start = T)
| Window | Customer cancel online | Promotion from waitlist | Join waitlist (if full) | Book a free seat | Staff cancel a booking | Attendance |
|---|---|---|---|---|---|---|
| Before T − 24 h (incl. exactly T − 24 h) | ✓ (RULE-04) | ✓ automatic | ✓ | ✓ | ✓ | — |
| After T − 24 h, before T − 2 h | Only bookings promoted after T − 24 h (until T − 2 h, RULE-09) | ✓ automatic | ✓ | ✓ (warned: can't cancel online, FR-32) | ✓ | — |
| From T − 2 h (promotion cut-off) to T | Only promoted-late bookings at exactly T − 2 h; otherwise — | — (waitlist closed; entries → Not promoted within 5 min) | — | ✓ anyone | ✓ | — |
| From T to T + 7 days | — | — | — | — | — | ✓ set and change (RULE-12) |
| After T + 7 days | — | — | — | — | — | — (locked) |
| After T + 24 months | Identity removed from bookings, entries and marks (RULE-17) | | | | | |

Worked example ("Pinch pots", T = Sat 16 Jan 2027 10:00): cancel-by Fri 15 Jan 10:00:00 · promotion cut-off Sat 08:00:00 · attendance until Sat 23 Jan 10:00:00 · anonymised in the daily run after Tue 16 Jan 2029 10:00.

## Class
```mermaid
stateDiagram-v2
    [*] --> Scheduled: staff create (FR-54)
    Scheduled --> Scheduled: staff edit details / start+duration if none booked or waiting / capacity (FR-58..62)
    Scheduled --> Cancelled: staff cancel, before T (FR-63)
    Scheduled --> Deleted: staff delete, never booked or waited (FR-65)
    Scheduled --> Started: clock reaches T
    Cancelled --> [*]
    Deleted --> [*]
    Started --> [*]
```
"Started" is derived from the clock (start ≤ now), not stored.

| Transition | Who | Preconditions | Side effects |
|---|---|---|---|
| → Scheduled | Teacher, Admin | Field rules; start later than now; teacher Active | Appears on the schedule |
| Scheduled → Scheduled (details) | Teacher, Admin | Not started | None; no emails (Q-07) |
| Scheduled → Scheduled (start, duration) | Teacher, Admin | Not started; no Confirmed booking; no Waiting entry | None |
| Scheduled → Scheduled (capacity) | Teacher, Admin | Not started; 1–30; ≥ Confirmed bookings | Increase before cut-off promotes Waiting entries in order (FR-44) + promotion emails |
| Scheduled → Cancelled | Teacher, Admin | Not started; confirmation dialog names the class and the number affected | All Confirmed bookings and Waiting entries → Cancelled by studio; "Class cancelled" emails; shown as "Cancelled" until T |
| Scheduled → Deleted | Teacher, Admin | No booking or entry ever existed | Removed from schedule and lists |
| Scheduled → Started | System (clock) | now ≥ T | Leaves the public schedule; booking and staff cancel close; attendance opens |

## Booking
```mermaid
stateDiagram-v2
    [*] --> Confirmed: customer books / staff book for customer (FR-26, FR-72)
    [*] --> Confirmed: promoted from waitlist (FR-44)
    Confirmed --> CancelledByCustomer: customer cancels, now ≤ cancel-by (FR-37)
    Confirmed --> CancelledByCustomer: customer closes account, before T (FR-83)
    Confirmed --> CancelledByStaff: staff cancel, before T (FR-39)
    Confirmed --> CancelledByStudio: class cancelled (FR-63)
    Confirmed --> [*]: class starts (stays Confirmed; attendance mark follows)
    CancelledByCustomer --> [*]
    CancelledByStaff --> [*]
    CancelledByStudio --> [*]
```
UI labels: Confirmed · Cancelled by customer · Cancelled by staff · Cancelled by studio. A cancelled booking is never reopened; booking again creates a new booking (ASSUMPTION-09).

| Transition | Who | Preconditions | Side effects |
|---|---|---|---|
| → Confirmed (book) | Customer (own), Teacher/Admin for a customer | Customer Active; class Scheduled, not started; seats left ≥ 1 at write time; no Confirmed booking or Waiting entry for this class (RULE-01..03, RULE-19) | Seats left −1; cancel-by = T − 24 h; "Booking confirmed" email |
| → Confirmed (promotion) | System | Seat freed before T − 2 h; this entry is the earliest Waiting one; same operation as the freeing action (RULE-07) | Entry → Promoted; cancel-by = T − 24 h, or T − 2 h if promoted after T − 24 h (RULE-09); "You have a seat" email |
| Confirmed → Cancelled by customer | Customer (own) | now ≤ cancel-by | Seat freed → promotion if before T − 2 h; cancellation email |
| Confirmed → Cancelled by customer (account closure) | Customer (own) | Class not started; password re-entered | Seat freed → promotion; account-closed email covers it (no separate cancellation email) |
| Confirmed → Cancelled by staff | Teacher, Admin | now < T | Seat freed → promotion if before T − 2 h; cancellation email to customer; no staff email (FR-52) |
| Confirmed → Cancelled by studio | Teacher, Admin (via class cancel) | Class cancelled | "Class cancelled" email |

Concurrency (NFR-03, NFR-04): the seat check, the insert and any promotion happen atomically per class, so Confirmed ≤ capacity and, before T − 2 h, never "free seat and Waiting entry" at once.

## Waitlist entry
```mermaid
stateDiagram-v2
    [*] --> Waiting: customer joins / staff add for customer (FR-40, FR-72)
    Waiting --> Promoted: seat freed before cut-off, earliest entry (FR-44)
    Waiting --> Left: customer leaves (FR-43) / customer closes account (FR-83)
    Waiting --> NotPromoted: cut-off passes (FR-45)
    Waiting --> CancelledByStudio: class cancelled (FR-63)
    Promoted --> [*]
    Left --> [*]
    NotPromoted --> [*]
    CancelledByStudio --> [*]
```
UI labels: Waiting (with position) · Promoted · Left · Waitlist closed, no seat (Not promoted) · Cancelled by studio.

| Transition | Who | Preconditions | Side effects |
|---|---|---|---|
| → Waiting | Customer (own), Teacher/Admin for a customer | Customer Active; class Scheduled and full; now < T − 2 h; no Confirmed booking or Waiting entry for this class | Position = number of Waiting entries + 1 (in join-time order); shown to the customer; no email |
| Waiting → Promoted | System | A seat is freed (cancellation, account closure, capacity increase) before T − 2 h and this entry is earliest | New Confirmed booking; positions behind move up; promotion email |
| Waiting → Left | Customer (own) | Any time while Waiting | Positions behind move up; no email (account closure: covered by the account-closed email) |
| Waiting → Not promoted | System | now ≥ T − 2 h; job runs within 5 min (NFR-09) | "No seat came free" email |
| Waiting → Cancelled by studio | Teacher, Admin (via class cancel) | Class cancelled | "Class cancelled" email |

## Attendance mark
```mermaid
stateDiagram-v2
    [*] --> Unmarked: class starts (each Confirmed booking)
    Unmarked --> Attended: staff mark, T ≤ now ≤ T + 7 d
    Unmarked --> NoShow: staff mark, T ≤ now ≤ T + 7 d
    Attended --> NoShow: staff change, within window
    NoShow --> Attended: staff change, within window
    Unmarked --> [*]: window ends (stays Unmarked)
    Attended --> [*]: window ends (locked)
    NoShow --> [*]: window ends (locked)
```
| Transition | Who | Preconditions | Side effects |
|---|---|---|---|
| Unmarked → Attended / No-show, and changes | Teacher, Admin | Booking Confirmed; T ≤ now ≤ T + 7 days (RULE-12) | Audit of who and when; no consequence for no-shows (ASSUMPTION-12); visible to the customer in history and data download |

## Customer account
```mermaid
stateDiagram-v2
    [*] --> Unconfirmed: visitor signs up (FR-09)
    Unconfirmed --> Active: email link used within 24 h (FR-12)
    Unconfirmed --> Deleted: 7 days after sign-up (FR-89)
    Active --> Warned: 23 months without sign-in or booking (FR-87)
    Warned --> Active: customer signs in
    Warned --> Closed: 30 days after warning (FR-88)
    Active --> Closed: customer closes account (FR-83, FR-84)
    Closed --> [*]
    Deleted --> [*]
```
"Warned" is an Active account with a pending deletion date; the customer can still book.

| Transition | Who | Preconditions | Side effects |
|---|---|---|---|
| → Unconfirmed | Visitor | Field rules; email unused; 18+ confirmed | Confirmation email (24 h link) |
| Unconfirmed → Active | Link holder | Link unused, not superseded, ≤ 24 h old | Can book and join waitlists |
| Unconfirmed → Deleted | System (daily) | 7 days since sign-up | Record removed |
| Active → Warned | System (daily) | No sign-in and no booking for 23 months | Warning email with the deletion date |
| Warned → Active | Customer | Signs in before the deletion date | Deletion date cleared |
| Warned → Closed | System (daily) | 30 days since warning, no sign-in | As account closure, without the password step; account-closed email (FR-85) |
| Active → Closed | Customer (own) | Password re-entered | Future bookings cancelled, entries Left (promotion runs); name, email, phone, password erased; sessions ended; account-closed email; past records kept without identity |

## Staff account
```mermaid
stateDiagram-v2
    [*] --> Invited: admin invites (FR-74) / first start (FR-73)
    Invited --> Active: set-password link used within 72 h (FR-75)
    Invited --> Invited: first-admin link re-sent on restart (FR-73)
    Active --> Active: admin changes role (FR-79)
    Active --> Deactivated: admin deactivates (FR-77)
    Invited --> Deactivated: admin deactivates (FR-77)
    Deactivated --> [*]
```
| Transition | Who | Preconditions | Side effects |
|---|---|---|---|
| → Invited | Admin; system for the first admin | Email unused across all accounts | Set-password email (72 h link) |
| Invited → Active | Link holder | Link valid; password rules | Can sign in |
| Active → Active (role) | Admin | At least one Active admin remains | New role from the member's next request |
| → Deactivated | Admin | Not self; not the last Active admin; teaches no Scheduled class that has not started | Sessions ended; email and password erased; name kept on classes; permanent (ASSUMPTION-28) |
