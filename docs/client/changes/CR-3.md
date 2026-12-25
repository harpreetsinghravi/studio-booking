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
| As agreed, not built yet: no limit on joining waitlists | The same two numbers, counted separately from bookings |
| Nothing is said about it | Over the limit nothing is booked or joined. The page says when to try again and gives the studio's phone number |

**What counts:** the customer's own bookings and waitlist places, also those they cancelled or left. **What doesn't:** refused tries, bookings by staff, and seats that come from the waitlist. Cancelling and leaving a waitlist are never limited.

**This changes an earlier answer.** On 2026-12-21 you accepted, in question Q-11: "There is no limit on how many different classes a customer books." A person can still book any number of different classes, just not more than 20 in one hour.

**Acceptance criteria:** none changes and none is added. No criterion comes near these numbers. The limit is tested against NFR-12, like the other limits there.

## Impact analysis
| Area | Impact |
|---|---|
| Requirements (FR/US/AC added, changed, removed) | Changed: NFR-12 (the limit), FR-26 and FR-40 (a reference to it, for the customer's own requests only). A note at Q-11. Added or removed: none. Criteria: 196, as before |
| Design (architecture, data model, API contract, screens) | ADR-007 point 5; threat D-4; one more answer ("too many") when booking and when joining a waitlist, which doesn't break older clients; one message each on the class page. No database change |
| Plan (slices affected; done slices to reopen) | Bookings in 2c-fix, waitlists with joining in 3a. Both before real emails go out |
| Compliance (obligations register, legal pages) | No new data is stored: the existing bookings are counted. The privacy notice gets one sentence about this use when the limit is built. It stays a draft that a lawyer must review before real customers use the site |
| Hosting/running cost | None: still $0 a month |
| Risk | Low. A customer who really books more than 20 classes within an hour has to wait or call. ⚠️ The numbers are judgement, not measured. Someone with many accounts can still cause more emails; each account needs its own confirmed address |

## Estimate
About 0.15 factory session, joining included (judgement, not calibrated ⚠️). It is part of the 0.75 for the whole of change proposal 3, which takes the project from about 21.1 to about 21.9 expected sessions. With the high estimate it is 22.5, above the 22 accepted at A2.

- **Price impact:** none ($0).
- **Schedule impact:** no milestone moves.

## If you refuse
Change proposal 3 can go on without it: D1 to D3 then need only A2, after the limit has been taken out of the documents (list in change-proposal-3.md §3). The gap must then be closed another way before real emails go out.

## Decision
**Not yet recorded.** The owner records it with `/factory-approve studio-booking CR-3` (approve, approve with notes, or reject). The edits are ready on the branch `design/change-proposal-3`. They take effect, and code is written, only after CR-3, A1 and A2 are recorded.
