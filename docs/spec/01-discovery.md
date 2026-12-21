# Discovery: Studio Booking

Product analyst, P1, 2026-12-21. Sources: `00-idea.md`, `idea-brief.md`, `docs/client/proposal.md` (A0 approved; PA-01..PA-10), answers Q-01..Q-03. New questions: Q-04..Q-12 in `open-questions.md`. Assumptions: `assumptions.md` (ASSUMPTION-01..18). Where a rule below depends on an open question, it states the **default** and the question ID, and it changes if the owner answers differently.

## Product goal and outcomes
**Product Goal:** customers of a small pottery studio see upcoming classes and book, cancel or wait for a seat themselves, and staff run the schedule, rosters and attendance without phone or email back-and-forth.

| # | Outcome | Measure | Verified by |
|---|---|---|---|
| O1 | Customers self-serve | 100% of UAT bookings, cancellations and waitlist joins are completed by the customer persona with no staff action | UAT script (M5) |
| O2 | No overbooking | 0 classes with confirmed bookings > capacity; with 1 seat left and 20 simultaneous booking requests, exactly 1 is confirmed | Automated concurrency test (proposal §1.2) |
| O3 | Freed seats fill themselves | 100% of seats freed before the promotion cut-off (RULE-08) go to the first waitlisted customer in the same operation as the cancellation, with no staff action | Integration test + E2E |
| O4 | Pilot | `release-audit.mjs` READY at A3 with every slice's review loop closed | Gate report |

Post-launch outcome (not measurable in the pilot, no real customers): booking-related phone calls and emails to the studio fall to near zero.

## Needs behind the idea
| Stated in the idea (solution) | Underlying need | Who has it | Evidence |
|---|---|---|---|
| Public schedule with seats left | Decide whether and when to come without asking the studio; the studio wants classes to fill | Visitor, studio owner | Idea; brief must-have 1 |
| Customers create an account | The studio knows who is coming and can reach them; customers manage their own bookings. An account is one solution: a passwordless email-link sign-in would meet the same need (left to design, ASSUMPTION-02) | Customer, staff | Idea; proposal scope 2 |
| Book a seat | Secure a place at a known time without a phone call | Customer | Idea |
| See their bookings | Remember what they booked and by when they can still cancel | Customer | Idea |
| Cancel up to 24 hours before | Customers free seats they can't use; the studio gets enough notice to refill a seat instead of losing it (payment is taken at the studio, so an empty seat is lost revenue) | Customer, studio owner | Idea; reason inferred ⚠️ |
| Waitlist with automatic promotion | Full classes still capture demand; freed seats refill fairly (first come) with no staff work | Customer, studio owner | Idea; proposal success 3 |
| Staff create classes (date, time, teacher, capacity) | Publish and change the schedule without a developer; cap numbers to wheels/tables available | Studio admin, teacher | Idea |
| See who is booked | Prepare materials for the real headcount; greet people; contact them if the class changes | Teacher | Idea |
| Mark attendance | Know who came: which customers to collect payment from at the studio and who did not show. The idea does not state the purpose (ASSUMPTION-12) | Teacher, studio owner | Idea; purpose inferred ⚠️ |
| Payment at the studio | Avoid online payments entirely (keeps card data and PCI out of scope) | Studio owner | Idea; proposal out of scope |

## Impact map (Adzic)
**Goal:** classes fill and are run without booking admin by phone or email.

| Actor | Impact (behaviour change) | Deliverables |
|---|---|---|
| Visitor (prospect) | Checks availability and books online instead of phoning | Public schedule with seats left; class details; sign-up |
| Customer | Books, and cancels early enough for the seat to be refilled | Booking; My bookings with an explicit "cancel by" time; cancellation; booking emails |
| Waitlisted customer | Gets a freed seat without chasing the studio | Waitlist join/leave; automatic promotion; promotion email |
| Teacher | Prepares for the actual headcount and records who came | Roster; attendance marking; cancel a booking for a customer who calls late (Q-04) |
| Studio admin (owner) | Publishes and adjusts the schedule self-serve; manages staff | Class create/edit/cancel; staff accounts; class-cancelled emails |
| Customer as data subject | Trusts the studio with their details | Privacy notice; data download; account deletion; retention (Q-09) |

No deliverable lacks an impact. The weakest link is attendance (impact assumed, ASSUMPTION-12); it stays because the idea names it.

## Four risks (Cagan)
| Feature | Value | Usability | Feasibility | Viability | Note |
|---|---|---|---|---|---|
| Public schedule | Search visibility of client-rendered pages (proposal R3) | Must scan well on a phone; seat counts can be stale between page loads | Low | Low | Stale counts handled by RULE-01 at booking time |
| Customer accounts | Low | Sign-up friction (email confirmation) could deter first bookings | Low | Privacy obligations across US states, EU, UK (R4) | Q-09, Q-10 |
| Booking / no overbooking | Core | Low | **High**: last seat under simultaneous requests (R1) | Low | Enforce in the database; concurrency test |
| Cancel up to 24 h | Core | **High**: deadline edges and DST (R5); what a late customer does | Medium | Low | Q-04; always show the exact cancel-by time |
| Waitlist + automatic promotion | High (fills seats) | **High**: a customer can get a seat at short notice without acting | **High**: promotion racing a direct booking or a second cancellation | Low | Q-05; RULE-07 invariant |
| Staff class management | Core | Non-technical owner (PA-02) needs forgiving forms | Medium: edits to classes that already have bookings | Low | Q-07 |
| Roster and attendance | Medium | Low | Low | Personal data shown to staff (minimise) | Q-08 |
| Emails | Needed for promotion to work in practice | Low | $0 and no external accounts in the pilot | A real provider later is a cost (R6) | Q-06, ASSUMPTION-14 |

## Users and roles
Draft roles; the staff split depends on Q-08.

| Role | Who | Top 3 frequent tasks | Riskiest task |
|---|---|---|---|
| ROLE-visitor | Anyone, not signed in | Browse the schedule; read class details; sign up | None (read-only); must never see customers' personal data |
| ROLE-customer | Adult (18+) member of the public with an account | Book a seat; check My bookings; cancel or join/leave a waitlist | Cancelling near the deadline; being promoted at short notice |
| ROLE-teacher | Studio staff member who teaches (default of Q-08) | Create/edit classes; view roster and waitlist; mark attendance | Changing or cancelling a class that already has bookings |
| ROLE-admin | Studio owner (default of Q-08; not technical, PA-02) | Everything a teacher does; manage staff accounts; cancel classes | Deactivating staff; cancelling a full class |

The factory owner operates the system (updates, backups, hosting; PA-02) outside the app and has no in-app role. Automatic promotion is done by the system, not a role.

## Domain rules (Example Mapping)
Rules carry stable IDs and move into `02-requirements.md` unchanged. Times are studio local time (Q-10 default America/New_York). Red cards are the open questions.

### Schedule and classes
- **RULE-13** A class is a single session with a start date and time in the future, a duration, a teacher and a capacity (Q-12; fields ASSUMPTION-05; capacity range ASSUMPTION-06).
  - Staff create "Wheel throwing basics", Tue 12 Jan 2027 18:30, 2 h, teacher Mira, capacity 8 → it appears on the public schedule with "8 seats left".
  - Staff try to create a class starting yesterday → refused: "Choose a start time in the future".
- **RULE-15** The public schedule lists classes from now on in start order; a class leaves the public schedule at its start time (ASSUMPTION-07).
  - At 18:29 on 12 Jan the class above is listed; at 18:30 it is not.
- **RULE-01** Seats left = capacity − confirmed bookings, never below 0. A booking is confirmed only if a seat is free at the moment it is stored.
  - Capacity 8, 7 booked, Ana books → 0 left; schedule shows "Full".
  - 1 seat left; Ana and Ben book in the same second → exactly one confirmed; the other sees "This class has just filled up" and is offered the waitlist.
- **RULE-10** Changes to a class that has bookings or waiting customers follow Q-07 (default: cancel any time before start; no date/time change; capacity never below confirmed bookings; extra capacity promotes from the waitlist).
  - Capacity 8 with 8 booked: staff set 6 → refused: "8 people are booked; capacity can't go below 8".
  - Teacher ill: staff cancel the class → 8 bookings and 2 waitlist entries end as "Cancelled by studio"; 10 emails sent (Q-06).

### Booking
- **RULE-02** A customer holds at most one confirmed booking or one waitlist entry per class, never both, and a booking is one seat (Q-11).
  - Ana is booked on Tue's class and tries again → "You're already booked for this class".
- **RULE-03** Booking is open until the class starts (Q-05 default).
  - Seat free, Ana books Tue 18:10 for the 18:30 class → confirmed. At 18:30 → no longer bookable.
- **RULE-14** Customers see only their own bookings and waitlist entries; no customer's name is shown to visitors or other customers.
  - Ben opens the address of Ana's booking → "not found" (no hint that it exists).

### Cancellation
- **RULE-04** A customer may cancel in the app while the class start is 24 hours or more away, measured as 24 elapsed hours; at exactly 24 h it is still allowed (Q-04). Every booking shows its exact "cancel by" time.
  - Class Sat 16 Jan 2027 10:00 → cancel by Fri 15 Jan 10:00. Fri 09:59 → cancelled. Fri 10:00:00 → cancelled. Fri 10:00:01 → refused: "Too late to cancel online. Please contact the studio."
  - DST: class Sun 14 Mar 2027 10:00 (US clocks go forward that night) → 24 elapsed hours earlier is Sat 13 Mar **09:00**, which the booking shows as its cancel-by time. If the owner prefers "same clock time the day before" (10:00), Q-04 says so.
- **RULE-05** Only the booking's customer cancels it in the app; staff may cancel any booking on a customer's behalf until the class starts (Q-04 default). A freed seat follows RULE-07.
  - Ana phones Fri 18:00 for the Sat 10:00 class; Mira cancels Ana's booking → Ana emailed; first waitlisted customer promoted.
- After a cancellation the customer may book again if a seat is free (ASSUMPTION-09).

### Waitlist
- **RULE-06** A customer may join a class's waitlist only when it is full and before the promotion cut-off. Order is by join time; customers see their own position and may leave at any time (ASSUMPTION-09).
  - Ana joins 09:00 (#1), Ben 09:05 (#2). Ana leaves → Ben is #1. Ana rejoins → #2.
- **RULE-07** While anyone is waiting, a freed seat goes to the first waitlist entry immediately and is never offered to anyone else. Invariant: before the cut-off a class never has both a free seat and a non-empty waitlist.
  - Full class, Ana #1, Ben #2; Cara cancels → Ana confirmed and emailed; Ben #1; seats left stays 0.
  - Cara cancels and Dan presses Book in the same second → Ana gets the seat; Dan sees "Full – join the waitlist".
  - Capacity raised 8 → 10 with 3 waiting → the first two are confirmed; the third becomes #1.
- **RULE-08** Automatic promotion stops 2 hours before the class starts; remaining entries end as "Not promoted" (customers emailed) and any seat freed later is open to anyone until the start (Q-05).
  - Class 18:30 (cut-off 16:30); seat freed 16:15 → first waitlisted customer promoted. Seat freed 16:31 by staff → nobody promoted; waitlist already closed; seat shows as free to anyone.
- **RULE-09** A customer promoted less than 24 hours before the class may cancel in the app until the promotion cut-off (Q-05).
  - Promoted Mon 20:00 for Tue 18:30 → may cancel until Tue 16:30.

### Staff
- **RULE-11** Roster: staff see, per class, the confirmed customers (name, email, phone if given) and the waitlist in order (Q-08).
- **RULE-12** Attendance: each confirmed booking is marked Attended or No-show from the class start until 7 days after; marks can be corrected in that window; no automatic consequence follows a no-show (ASSUMPTION-12).
  - Class Tue 18:30: at 18:00 attendance can't be marked yet; Wed → Mira marks Ana Attended, Ben No-show; next Tue 18:31 → marks are locked.

### Red cards (moved to `open-questions.md`)
Q-04 cancellation edge and late cancellations · Q-05 waitlist near the class · Q-06 notifications · Q-07 class changes with bookings · Q-08 staff roles · Q-09 retention and account deletion · Q-10 location, time zone and audience · Q-11 seats per booking · Q-12 single sessions vs courses.

## Edge cases to cover in requirements and tests
1. Two customers take the last seat at the same moment (RULE-01).
2. A cancellation and a direct booking race for the freed seat while someone is waiting (RULE-07).
3. Two cancellations at the same moment with two people waiting: both promoted, in order, no one skipped or promoted twice.
4. Cancel at exactly 24 h 00 m 00 s, and 1 s later (RULE-04); the server clock decides, not the browser.
5. Cancel-by time across a DST change, both spring forward and fall back (RULE-04).
6. A class starting within 24 hours is booked: it shows "can't be cancelled online" before the customer confirms.
7. Seat counts on an open page are stale; booking a class that filled meanwhile fails with an explanation and offers the waitlist.
8. Double-submit of Book or Cancel (double click, retry after a timeout) has the effect of one request.
9. Promotion inside 24 h (RULE-09) and at the 2-hour cut-off (RULE-08).
10. Capacity increased with people waiting; capacity reduced below confirmed bookings (RULE-10).
11. A class cancelled by the studio with bookings and a waitlist; the customers can't cancel it again or rebook it.
12. A customer closes their account with future bookings and waitlist entries: seats freed and promoted (Q-09).
13. The customer at the head of the waitlist closes their account at the moment a seat frees.
14. A staff member is deactivated while assigned as teacher to future classes (Q-08).
15. Sign-up with an email that differs only in letter case from an existing account (ASSUMPTION-02).
16. Session expires between choosing a class and confirming the booking.
17. Visitor or another customer requests a booking, waitlist entry or roster by guessing its address (RULE-14).
18. Email sending fails after a promotion: the seat stays assigned; the email is retried; My bookings is the source of truth.
19. Schedule empty (no future classes); My bookings empty; roster empty; waitlist empty.
20. A customer in another time zone sees times in studio time with the zone labelled (ASSUMPTION-15).

## Story map (Patton) and walking skeleton
| Backbone activity | Stories beneath (release order top to bottom) |
|---|---|
| Set up the studio (admin) | Sign in as staff · manage staff accounts |
| Publish classes (staff) | Create a class · edit a class · cancel a class |
| Discover classes (visitor) | See the schedule with seats left · see class details |
| Join (visitor → customer) | Sign up · confirm email · sign in/out · reset password |
| Book (customer) | Book a seat · see My bookings |
| Change plans (customer) | Cancel before the deadline · close account · download my data |
| Wait for a seat (customer) | Join waitlist · see position · leave waitlist · get promoted automatically |
| Run the class (teacher) | See roster and waitlist · cancel a booking for a customer · mark attendance |

**Walking skeleton** (proposal M3): staff sign in → create a class → the public schedule shows it with seats left. Then booking (slice 2) and waitlist plus attendance (slice 3), as the proposal's build order expects.

## Data and privacy seeds
Candidate entities (key attributes; PII marked): **Customer account** (name PII, email PII, phone optional PII, password hash, 18+ confirmation, created, last sign-in) · **Staff account** (name PII, email PII, role, active) · **Class** (title, description, start, duration, teacher, capacity, status) · **Booking** (customer, class, status, booked at, cancelled at, cancelled by) · **Waitlist entry** (customer, class, joined at, status) · **Attendance mark** (booking, attended/no-show, marked by, marked at) · **Email outbox** (recipient PII, template, status). Volumes per Q-03: ≤ 300 customers, ~780 classes and ~7,200 bookings a year.

Preliminary legal applicability (the register itself is `docs/legal/obligations.md`, written later; not legal advice):
- **EU GDPR / UK GDPR:** apply if the studio is established there or offers its services to people there (Art. 3). The Q-10 default builds rights features for every customer anyway (privacy notice, access/download, correction, deletion, retention).
- **California CCPA/CPRA, New Jersey NJDPA, Indiana ICDPA, Utah UCPA:** a 300-account studio that sells no data is far below every threshold (legal pack privacy-and-cookies §3, us-states §1); recorded with ASSUMPTION-13 (no selling or sharing, no ad pixels). **Michigan:** no comprehensive law reported in force ⚠️.
- **New York SHIELD Act:** reasonable safeguards and breach notice for NY residents' private information; account credentials (email plus password) are understood to count ⚠️ (verify GBL §899-aa definition in the legal phase).
- **EU/UK cooling-off:** leisure services for a specific date are understood to be excluded from the 14-day withdrawal right (CRD Art. 16(l)) ⚠️ not retrieved by the legal pack; confirm in the legal phase. Payment at the studio means no online contract value is taken.
- **Adults only:** sign-up confirms 18+ (ASSUMPTION-01), so no children's data rules are triggered by design.
- **Cookies:** only strictly necessary ones (ASSUMPTION-13), so no consent banner is needed; stated in the privacy notice.

## Domain glossary (draft)
Superseded by the glossary in `SRS.md` §1.3 (P3, 2026-12-21); kept here as the discovery record.

| Term | Meaning | Not to be confused with |
|---|---|---|
| Studio | The single pottery studio running the classes (Q-10) | Room or wheel |
| Class | One scheduled session of a pottery activity with a start, duration, teacher and capacity | Course (several sessions booked together; out of scope by Q-12 default); class type |
| Class start | The date and time the class begins, in studio time | Time the booking was made |
| Capacity | The maximum number of confirmed bookings for a class | Seats left |
| Seat | One place in a class for one customer | Booking |
| Seats left | Capacity minus confirmed bookings, never below 0 | Waitlist length |
| Full | A class with 0 seats left | Cancelled class |
| Booking | A customer's claim on one seat in one class; status Confirmed, Cancelled by customer, Cancelled by staff (P2, staff cancel for a customer), Cancelled by studio (class cancelled) | Waitlist entry; reservation (not used) |
| Cancel-by time | The last moment a customer may cancel a booking in the app: class start − 24 h (RULE-04), or the promotion cut-off for a booking promoted after that moment (RULE-09, P2) | Promotion cut-off |
| Late cancellation | A cancellation after the cancel-by time; only staff can make it (Q-04) | No-show |
| Waitlist | The ordered list of customers waiting for a seat in a full class | Booking list (roster) |
| Waitlist entry | One customer's place in a waitlist; status Waiting, Promoted, Left, Not promoted, Cancelled by studio | Booking |
| Waitlist position | 1-based rank of a Waiting entry by join time | |
| Promotion | Automatic conversion of the first waitlist entry into a confirmed booking when a seat frees | Manual booking by staff (not offered) |
| Promotion cut-off | 2 h before class start; promotion stops and the waitlist closes (RULE-08) | Cancel-by time |
| Cancel a booking | End one customer's booking | Cancel a class (ends all bookings of that class) |
| Roster | Staff view of a class's confirmed customers and its waitlist | Schedule |
| Attendance mark | Staff record of Attended or No-show for one confirmed booking | Booking status |
| No-show | A confirmed customer who did not attend; no automatic consequence | Late cancellation |
| Schedule | The public list of upcoming classes | Roster |
| Visitor | Anyone using the site without signing in | Customer |
| Customer | A signed-up adult who books classes | Staff |
| Staff | Studio people using the back office: admin and teachers (Q-08) | Factory owner (operator) |
| Teacher | Staff member who leads a class and is named on it | Admin |
| Admin | The studio owner's staff role, with staff-account management | Factory owner |
| Studio time | The studio's local time zone, used for every displayed and computed time (Q-10) | Viewer's local time |
