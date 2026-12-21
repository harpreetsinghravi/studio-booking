# Backlog: Studio Booking

Ordered by the product-owner (walking skeleton → risk-first → value per effort). Musts ≤ ~60% of effort.

Draft order by the product analyst (P2, 2026-12-21); the product-owner agent re-orders, and the architect fixes the slice plan at P7. Size: S ≈ a third of an agent session, M ≈ half to a whole session (for splitting only, never a velocity measure). Slices are vertical (UI + API + DB + tests) and follow the proposal's build order, with one addition (slice 4, see below).

| Order | Story | Priority | Size | Why here |
|---|---|---|---|---|
| **Slice 0: foundation** (pack #1, sign-in, staff accounts, CI) | | | | |
| 1 | US-01 First admin account at installation | Must | S | Nothing else can be used without an admin |
| 2 | US-02 Staff sign in and out | Must | M | Gate for every back-office story; carries the authz-negative pattern |
| 3 | US-03 Admin invites staff | Must | M | Teachers need accounts before they create classes |
| 4 | US-06 Reset a forgotten password | Must | M | Shares the token mechanism with US-03; needed by every role |
| 5 | US-04 Deactivate a staff account | Must | M | Completes staff access control (BR-10) |
| 6 | US-05 Change a staff member's role | Should | S | Low risk; can slip without blocking anything |
| **Slice 1: walking skeleton** (schedule + class admin; milestone M3) | | | | |
| 7 | US-08 Create a class | Must | M | First half of the walking skeleton |
| 8 | US-09 Public schedule with seats left | Must | M | Second half of the walking skeleton (M3 demo) |
| 9 | US-10 Class details | Must | S | Shows the cancel-by time early, so the rule is visible at M3 |
| 10 | US-11 Back-office class list | Must | S | Staff need to find classes to edit them |
| 11 | US-12 Edit a class | Must | M | Q-07 rules for start and duration; capacity follows in slice 3 |
| 12 | US-07 Legal pages | Must | S | Privacy notice must exist before sign-up in slice 2 |
| 13 | US-13 Copy a class | Should | S | Saves staff time on weekly repeats |
| 14 | US-14 Delete an unused class | Should | S | Tidies mistakes; cancellation covers the rest |
| **Slice 2: booking and cancellation** | | | | |
| 14a | US-40 Legal page content (added P3) | Must | S | Privacy notice content must be complete before sign-up links to it (NFR-23); terms restate the approved rules; from `docs/legal/obligations.md` |
| 15 | US-15 Sign up | Must | M | Customers must exist before booking |
| 16 | US-16 Confirm email | Must | S | Booking requires a confirmed address (RULE-19) |
| 17 | US-17 Customer sign-in with return to class | Must | S | Reuses US-02; adds the return path |
| 18 | US-18 Book a seat | Must | M | Core value (BR-02) |
| 19 | US-19 Last seat to exactly one person | Must | M | Highest feasibility risk (R1): proven right after the first booking path |
| 20 | US-20 My bookings | Must | M | Customers see what they booked and the cancel-by time |
| 21 | US-21 Cancel up to 24 h before | Must | M | Deadline edges and DST (R5) |
| 22 | US-22 Roster | Must | S | Moved from slice 3 (proposal WP7): staff need it to cancel for a customer; effort-neutral overall |
| 23 | US-23 Staff cancel a booking for a customer | Must | S | The only path after the cancel-by time (Q-04) |
| **Slice 3: waitlist, class changes and attendance** (milestone M4) | | | | |
| 24 | US-26 Join a waitlist | Must | M | Entry point for promotion |
| 25 | US-28 Automatic promotion | Must | M | Highest-risk rule (RULE-07, NFR-04); right after join |
| 26 | US-27 Leave a waitlist | Must | S | Keeps positions honest |
| 27 | US-29 Waitlist closes at the cut-off | Must | M | Completes Q-05; first scheduled job |
| 28 | US-30 Change capacity | Must | S | Capacity increase reuses promotion |
| 29 | US-31 Cancel a class | Must | M | Ends bookings and entries in bulk; emails |
| 30 | US-32 Waitlist on the roster | Must | S | Staff answer phone questions |
| 31 | US-33 Mark attendance | Must | M | Completes BR-06 |
| 32 | US-24 Staff book for a customer | Should | M | Q-13; reuses booking and waitlist rules |
| **Slice 4: account and privacy** (new; see note) | | | | |
| 33 | US-37 Close my account | Must | M | Erasure right; reuses cancellation and promotion |
| 34 | US-36 Download my data | Must | S | Access and portability right |
| 35 | US-25 Correct name and phone | Must | S | Rectification right |
| 36 | US-38 Anonymise after 24 months | Must | S | Retention (Q-09) |
| 37 | US-39 Inactive and unconfirmed account deletion | Must | M | Retention (Q-09); reuses closure |
| 38 | US-34 Change email address | Should | M | Rectification of email; reuses confirmation links |
| 39 | US-35 Change password | Should | S | Convenience; reset already covers recovery |

## Effort and MoSCoW share
Units: S = 1, M = 2. Must = 53 units (34 stories, incl. US-40 added at P3), Should = 8 units (6 stories), Could = 0. Must share = **87%**, above the ~60% guideline. Reason for the deviation: the Must scope is the approved A0 scope (proposal §2), and the owner's answers (Q-04..Q-13) made rules more precise rather than adding optional features. The contingency is the estimate range (up to 21 sessions), not Should scope. Dropping all Shoulds saves about 13% of effort.

## Note on slice 4 and the estimate
The proposal plans 3 slices after slice 0. Privacy self-service and retention (US-25, US-36..US-39) were anticipated as risk R4 ("more work in WP1 and the slices") but not costed as a work package. They form a coherent fifth slice (about 1–1.5 sessions). Q-07 (class cancel and capacity), Q-04 (staff cancel) and Q-13 (staff booking) also add work to slices 2–3. Expected total moves from 14.6 to roughly 16–17 sessions: the top of the 12–17 range, inside the 21-session upper bound. The orchestrator should raise this before A1 (proposal §2: material changes are raised before A1). The alternative is to fold slice 4 into slices 2 and 3, which keeps the slice count and makes those slices larger.
