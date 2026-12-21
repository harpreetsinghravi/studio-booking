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
Units: S = 1, M = 2. Must = 53 units (34 stories, incl. US-40 added at P3), Should = 8 units (6 stories), Could = 0. Must share = **87%**, above the ~60% guideline. Reason for the deviation: the Must scope is the approved A0 scope (proposal §2), and the owner's answers (Q-04..Q-13) made rules more precise rather than adding optional features. The contingency is the estimate range (up to 26 sessions after the re-estimate below; 21 at A0), not Should scope. Accepting this share or demoting Musts is the owner's decision at A1 (spec-critic S2.4); priorities are unchanged here. Dropping all Shoulds saves about 13% of effort.

## Note on slice 4 and the estimate
The proposal plans 3 slices after slice 0. Privacy self-service and retention (US-25, US-36..US-39) were anticipated as risk R4 ("more work in WP1 and the slices") but not costed as a work package. They form a coherent fifth slice (about 1–1.5 sessions). Q-07 (class cancel and capacity), Q-04 (staff cancel) and Q-13 (staff booking) also add work to slices 2–3. The P2 rough figure was 16–17 sessions; the per-package re-estimate below replaces it (expected 17.7). The orchestrator raises it in the A1 question (proposal §2: material changes are raised before A1). The alternative is to fold slice 4 into slices 2 and 3, which keeps the slice count and makes those slices larger, but not the effort.

## Re-estimate for A1
A1 fix round 1, 2026-12-21 (spec-critic finding S1.7). Same method and units as proposal §5: **factory sessions**; three-point estimate per work package, Expected E = (O + 4M + P) / 6, σ ≈ (P − O) / 6. Still uncalibrated (no finished factory apps yet). Story units are the backlog sizes above (S = 1, M = 2). Priorities are unchanged; whether to accept the 87% Must share or demote Musts is the owner's A1 decision.

| Work package | Story units | O | M | P | Expected | σ | Change from A0 and why |
|---|---|---|---|---|---|---|---|
| WP1 Discovery, requirements and SRS (P1–P3, spec-critic rounds, legal obligations) | — | 1 | 1.5 | 3 | 1.67 | 0.33 | Unchanged; the critic's fix round fits the M value |
| WP2 Stack and hosting selection (P3b) and A1 | — | 0.25 | 0.5 | 1 | 0.54 | 0.13 | Unchanged; P3b is done, same pack as assumed |
| WP3 Design (P4–P7) | — | 1 | 2 | 4 | 2.17 | 0.50 | Unchanged (17 screens and 10 emails were in view at A0 ⚠️ judgement) |
| WP4 Slice 0 foundation | 10 | 0.5 | 1.25 | 3 | 1.42 | 0.42 | +0.17: invite links, password reset, NIST blocklist (US-06, FR-20..22) and the `user-admin` adaptation (stack-decision §4) |
| WP5 Slice 1 walking skeleton | 11 | 1 | 1.75 | 3.5 | 1.92 | 0.42 | +0.25: Q-07 edit rules (US-12), legal pages (US-07), DST-safe class starts (FR-95), copy and delete (US-13, US-14, Should) |
| WP6 Slice 2 booking and cancellation | 15 | 1.25 | 2.5 | 4.5 | 2.63 | 0.54 | +0.46: roster moved in (US-22), staff cancel (US-23, Q-04), legal page content (US-40), sign-in return path (US-17) |
| WP7 Slice 3 waitlist, class changes and attendance | 15 | 1.25 | 2.5 | 5 | 2.71 | 0.63 | +0.54: capacity change and class cancellation (US-30, US-31, Q-07), staff booking (US-24, Q-13), waitlist on roster (US-32), wider NFR-04 concurrency mix; roster moved out |
| **WP7a Slice 4 account and privacy (new)** | 10 | 0.75 | 1.25 | 2.5 | 1.38 | 0.29 | New package: US-25, US-34..US-39 (rectification, download, closure, anonymisation, inactivity; Q-09). Was risk R4 at A0, not costed |
| WP8 Release review and documentation (P11–P14) | — | 0.5 | 1.25 | 2.5 | 1.33 | 0.33 | +0.25: one more slice to review; runbook security programme and breach procedure (NFR-26) |
| WP9 UAT, A3 and local deploy-prep rehearsal | — | 0.5 | 1 | 2 | 1.08 | 0.25 | Unchanged |
| WP10 Project management | — | 0.5 | 0.75 | 1.5 | 0.83 | 0.17 | Unchanged |
| **Total** | 61 | **8.5** | **16.25** | **32.5** | **17.67** | **1.30** (√Σσ²) | **+3.07 sessions** against A0 (14.6) |

**New expected total: about 17.7 factory sessions. Range: about 15–20 sessions** (E ± 2σ = 17.67 ± 2.60). As at A0, the packages share the same unknowns, so their errors are likely correlated: summing σ instead gives 17.67 ± 8.0, about 10–26 sessions, so treat **26 sessions** as the realistic upper bound (A0: 21).

Against A0: the expected value (17.7) is above the A0 range of 12–17 and the realistic upper bound rises from 21 to 26. The price stays $0 and running costs are unchanged (`docs/design/stack-decision.md`). Levers the owner can use at A1: drop the Should stories (8 units, about 13% of build effort; roughly −1.3 sessions, i.e. 8/61 of the 10.06 sessions in WP4–WP7a ⚠️ proportional estimate), or demote Must stories (the spec-critic names US-39, US-32 and the FR-19 return path in US-17 as candidates).
