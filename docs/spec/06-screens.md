# Screens: Studio Booking

Patterns from the factory UX catalogue (ux-patterns: list, detail, form, settings, auth, system). Public and customer screens (SCR-01..10) are art-directed to the approved visual direction (A2, ADR-013: distinctive, not templated). Staff screens (SCR-11..17) use the back-office app shell with role-filtered navigation. Page specs follow later in `docs/design/ux/pages/SCR-nn-<name>.md`. Every screen covers loading, empty, error and populated states and meets NFR-18.

| ID | Screen | Roles | Stories | Purpose |
|---|---|---|---|---|
| SCR-01 | Schedule (public home) | visitor, customer, teacher, admin | US-09, US-26, US-31 | Upcoming classes in start order with seats left, "Full" (join waitlist) or "Cancelled"; demo notice; studio contact; footer legal links. Pattern: list (card list on handset) |
| SCR-02 | Class details | visitor, customer, teacher, admin | US-10, US-17, US-18, US-19, US-21, US-26, US-27 | One class: description, times with end, teacher, seats left, price "paid at the studio", the cancel-by time a booking would get; the customer's own state for this class (book / booked + cancel / waitlist position + leave / join / closed). Pattern: detail |
| SCR-03 | Sign up | visitor | US-15 | Name, email, optional phone, 18+ confirmation, privacy-notice and terms links. Pattern: auth |
| SCR-04 | Sign in | visitor (customer, teacher, admin accounts) | US-02, US-17, US-18, US-26 | Email and password; returns to the page the user came from; lock-out message; how to finish a sign-up. Pattern: auth |
| SCR-05 | Confirm a new email address | customer (link holder) | US-34 | Confirms a new email address from an emailed link. Pattern: auth |
| SCR-06 | Forgot password | visitor | US-06 | Request a reset link; same message whether or not the account exists. Pattern: auth |
| SCR-07 | Set password | customer, teacher, admin (link holder) | US-01, US-03, US-06, US-16 | Set a password from a sign-up, reset or staff set-password link; expired, replaced and used link states, and "send a new link" for sign-up. Pattern: auth |
| SCR-08 | My bookings | customer | US-20, US-21, US-27, US-28, US-29 | Upcoming bookings with cancel-by and cancel action, waitlist places with position and leave action; past and cancelled items; empty state. Pattern: list |
| SCR-09 | My account | customer | US-25, US-34, US-35, US-36, US-37 | Edit name and phone; change email; change password; download my data; close account (consequences and password confirmation). Pattern: settings |
| SCR-10 | Legal page | visitor, customer, teacher, admin | US-07, US-40 | Privacy notice, terms of booking and accessibility statement (one layout, three pages; the content pages Visit and Booking rules use it too), with the draft-review note and the required content (FR-91..93). Pattern: content |
| SCR-11 | Classes (back office) | teacher, admin | US-11, US-13, US-14 | Upcoming and last-30-days classes with booked / capacity, waiting count and status chip; create, copy and delete actions. Pattern: list |
| SCR-12 | Class form | teacher, admin | US-08, US-12, US-13, US-30 | Create, edit or copy a class: title, description, start, duration, teacher, capacity, price; locked start and duration with explanation when people are booked or waiting. Pattern: form |
| SCR-13 | Class roster | teacher, admin | US-22, US-23, US-24, US-31, US-32, US-33 | One class: Confirmed customers with contact details, cancel-booking action, attendance marks in the window; waitlist in order; "Book for a customer"; "Cancel class" with the number of people affected. Pattern: detail |
| SCR-14 | Book for a customer (dialog) | teacher, admin | US-24 | Search an existing customer by ≥ 3 characters of name or email (≤ 10 results), then book a seat or add to the waitlist under the normal rules. Pattern: dialog on SCR-13 |
| SCR-15 | Staff accounts | admin | US-03, US-04, US-05 | List of staff with role and status; invite a staff member; change role; deactivate with reasons when refused. Pattern: list + form dialog |
| SCR-16 | Staff profile | teacher, admin | US-35 | Change own password; sign out. Pattern: settings |
| SCR-17 | System pages | all | US-02, US-10, US-20 | Not found (also used for other people's records, FR-35), access refused, generic error, signed out; each links back to the schedule or the class list. Pattern: system |

## Stories without their own screen
| Story | Why |
|---|---|
| US-19 | Concurrency rule; its UI outcome ("This class has just filled up") appears on SCR-02 |
| US-38 | Daily system job; no UI (effect visible on SCR-13 as anonymous entries) |
| US-39 | Daily system job; the warning and closure reach the customer by email |

## Emails (not screens; copy in content inventory C-12)
| Email | Trigger | Stories |
|---|---|---|
| Confirm your email | Sign-up, first or repeated, and a new link, also when asked for as a password reset: the link to choose a password (CR-2). Email change: the link to confirm the new address | US-15, US-16, US-34 |
| Reset your password | Password reset request | US-06 |
| Set your password (staff) | Staff invited; first admin | US-01, US-03 |
| Booking confirmed | Customer or staff booking | US-18, US-24 |
| You have a seat | Promotion from the waitlist | US-28, US-30 |
| Booking cancelled | Customer or staff cancellation; not sent for cancellations caused by account closure (FR-49) | US-21, US-23 |
| No seat came free | Waitlist closed at the cut-off; not sent to a customer who booked the class after the cut-off (FR-50) | US-29 |
| Class cancelled | Studio cancels a class | US-31 |
| Account will be deleted | 23 months since the last activity (RULE-17); says "unless you sign in or book a class" | US-39 |
| Account closed | Customer closure or inactivity closure | US-37, US-39 |

Staff accounts receive only the set-password and password-reset emails (ASSUMPTION-24); no booking notifications (FR-52).
