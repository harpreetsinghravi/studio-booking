# CR-3: A limit on how often one customer can book

| Field | Value |
|---|---|
| Requested by / date / channel | The factory, from the security review of increment 2c · 2026-12-25 · change proposal 3, D4 (`docs/design/change-proposal-3.md`). The studio owner decides |
| Classification | Change request (different behaviour). Until now every customer who may book gets a seat, however often they ask. No new feature: the agreed scope stays the same |
| Description | See "What changes" |

**The gap.** Someone with a script can book and cancel the same class without end. Every round sends two emails. With a full class, two accounts can do the same through the waitlist: one cancels, the other gets the seat, and the first joins again. No real person is affected today: the app runs only on the owner's Mac, with test data.

## What changes
| Today | After the change |
|---|---|
| No limit on how often a customer books | At most 20 bookings in any 60 minutes, and at most 5 of the same class in any 24 hours |
| No limit on joining waitlists (joining is built since increment 3a) | The same two numbers, counted separately from bookings |
| Nothing is said about it | Over the limit nothing is booked or joined. The page says when to try again and gives the studio's phone number |

**What counts:** the customer's own bookings and waitlist places, also those they cancelled or left. **What doesn't:** refused tries, bookings by staff, and seats that come from the waitlist. Cancelling and leaving a waitlist are never limited.

**This changes an earlier answer.** On 2026-12-21 you accepted, in question Q-11: "There is no limit on how many different classes a customer books." A person can still book any number of different classes, just not more than 20 in one hour.

**Acceptance criteria**
| Criterion | Change |
|---|---|
| AC-18.10 (new) | The 21st own booking within 60 minutes, or the 6th of the same class within 24 hours, is refused. Nothing is stored or emailed. The page says when to try again and gives the studio's phone number. At exactly 60 minutes or 24 hours booking works again |
| AC-26.10 (new) | The same for joining waitlists |

No other criterion changes.

## Impact analysis
| Area | Impact |
|---|---|
| Requirements (FR/US/AC added, changed, removed) | Changed: NFR-12 (the limit), FR-26 and FR-40 (a reference to it, for the customer's own requests only). ASSUMPTION-09 (rebooking and rejoining within the limit). A note at Q-11. Added: AC-18.10, AC-26.10. Removed: none. Criteria: 196 before, 198 after |
| Design (architecture, data model, API contract, screens) | ADR-007 point 5; threat D-4; one more answer ("too many") when booking and when joining a waitlist, which doesn't break older clients; one message each on the class page. No database change |
| Plan (slices affected; done slices to reopen) | Bookings and waitlists both in 2c-fix, which comes after 3b and before 3c. Before real emails go out |
| Compliance (obligations register, legal pages) | No new data is stored: the existing bookings are counted. The privacy notice gets one sentence about this use when the limit is built. It stays a draft that a lawyer must review before real customers use the site |
| Hosting/running cost | None: still $0 a month |
| Risk | Low. A customer who really books more than 20 classes within an hour has to wait or call. ⚠️ The numbers are judgement, not measured. Someone with many accounts can still cause more emails; each account needs its own confirmed address |

## Estimate
About 0.15 factory session, joining included (judgement, not calibrated ⚠️). It is part of the 0.95 for the whole of change proposal 3, which takes the project from about 21.1 to about 22.05 expected sessions, just over the 22 accepted at A2. With the high estimate it is 22.8.

- **Price impact:** none ($0).
- **Schedule impact:** no milestone moves.

## If you refuse
Tell us "without D4" and run nothing yet. We take the limit out of the documents first (list in change-proposal-3.md §3) and mark this change request as withdrawn. Then you run only A2, for the rest of the proposal. The gap must then be closed another way before real emails go out.

## Decision
**Not yet recorded.** To accept it, the owner runs `/factory-approve studio-booking CR-3`. To refuse it, no command is needed: see "If you refuse". The edits are ready on the branch `design/change-proposal-3`. They take effect, and code is written, only after CR-3, A1 and A2 are recorded.
