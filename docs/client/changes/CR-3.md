# CR-3: Booking limit, people of a cancelled class, outdated emails

| Field | Value |
|---|---|
| Requested by / date / channel | The factory, from the reviews of increments 2c and 3b · 2026-12-25, parts B and C added 2026-12-26 · change proposal 3 (`docs/design/change-proposal-3.md`). The studio owner decides |
| Classification | Change request (different behaviour). No new feature: the agreed scope stays the same |
| Description | Part A: a limit on how often one customer can book (D4). Part B: staff see who was affected by a cancelled class (D5). Part C: emails that are no longer true are not sent |

**Each part stands alone.** You can refuse A or B and accept the rest. C follows your answer to the database question for 3b (X-db-destructive). No real person is affected today: the app runs only on the owner's Mac, with test data.

## Part A: a limit on how often one customer can book
**The gap.** Someone with a script can book and cancel the same class without end. Every round sends up to two emails. With a full class, two accounts can do the same through the waitlist: one cancels, the other gets the seat, and the first joins again.

| Today | After the change |
|---|---|
| No limit on how often a customer books | At most 20 bookings in any 60 minutes, and at most 5 of the same class in any 24 hours |
| No limit on joining waitlists (joining is built since increment 3a) | The same two numbers, counted separately from bookings |
| Nothing is said about it | Over the limit nothing is booked or joined. The page says when to try again and gives the studio's phone number |

**What counts:** the customer's own bookings and waitlist places, also those they cancelled or left. **What doesn't:** refused tries, bookings by staff, and seats that come from the waitlist. Cancelling and leaving a waitlist are never limited.

**This changes an earlier answer.** On 2026-12-21 you accepted, in question Q-11: "There is no limit on how many different classes a customer books." A person can still book any number of different classes, just not more than 20 in one hour.

## Part B: who was booked on a cancelled class
**The gap.** Once a class is cancelled, its roster is empty. If a "Class cancelled" email doesn't arrive, staff can't look up whom to call, and somebody turns up for nothing.

| Today | After the change |
|---|---|
| The roster of a cancelled class shows nobody | It shows who was booked and who was waiting when the class was cancelled, with email and phone |

**Not shown:** anyone who had cancelled or left before. **Who sees it:** teachers and admins only, one class at a time, as before the cancellation. **How long:** as on every roster, until 24 months after the class or until the customer closes the account. Nothing new is stored.

## Part C: emails that are no longer true
**The gap.** The approved requirements say that these emails are always sent. After a mail outage, "You have a seat" could then arrive after "Class cancelled".

| Approved until now | After the change |
|---|---|
| Every email is sent, however late | An unsent email that a later change or the start of the class made untrue is not sent. "Class cancelled" always is |

It is built in 3b. It needs the database change of X-db-destructive (2026-12-26).

## Acceptance criteria
| Criterion | Change |
|---|---|
| AC-18.10 (new, A) | The 21st own booking within 60 minutes, or the 6th of the same class within 24 hours, is refused. Nothing is stored or emailed. The page says when to try again and gives the studio's phone number. At exactly 60 minutes or 24 hours booking works again; when both apply, at the later time |
| AC-26.10 (new, A) | The same for joining waitlists |
| AC-31.5 (new, B) | The roster of a cancelled class shows who was booked, not who had cancelled before. A customer is refused |
| AC-32.4 (new, B) | The same for who was waiting |

Part C adds no criterion; its server tests exist in 3b. No other criterion changes.

## Impact analysis
| Area | Impact |
|---|---|
| Requirements (FR/US/AC added, changed, removed) | A: NFR-12 (the limit), FR-26 and FR-40 (a reference to it, for the customer's own requests only), ASSUMPTION-09, a note at Q-11. B: FR-67, FR-68, RULE-11, "Roster" in the glossary. C: FR-53, NFR-28, ASSUMPTION-33. Removed: none. Criteria: 196 before, 200 after |
| Design (architecture, data model, API contract, screens) | A: ADR-007 point 5; threat D-4; one more answer ("too many") when booking and when joining, which doesn't break older clients; one message each on the class page. B: two answers of the API return more people, no new field; the roster page. C: ADR-005 and the data model. A and B need no database change |
| Plan (slices affected; done slices to reopen) | A: 2c-fix, which comes after 3b and before 3c, and before real emails go out. B: booked people in 2c-fix, waiting people in 3c, both before real customers. C: built in 3b |
| Compliance (obligations register, legal pages) | No new data is stored. The privacy notice gets one sentence about counting bookings (A) and names the people of a cancelled class where it says what staff see (B). It stays a draft that a lawyer must review before real customers use the site |
| Hosting/running cost | None: still $0 a month |
| Risk | Low. A: a customer who really books more than 20 classes within an hour has to wait or call. ⚠️ The numbers are judgement, not measured. Someone with many accounts can still cause more emails; each account needs its own confirmed address. B: staff see contact details a little longer in the day-to-day view, but of nobody new. C: an email already being sent still arrives |

## Estimate
A about 0.15 factory session, B about 0.10, C nothing more (judgement, not calibrated ⚠️). They are part of the 0.95 for the whole of change proposal 3. It takes the project from about 21.1 to about 22.05 expected sessions, and the range from the accepted 16 to 22 to about 19 to 25.

- **Price impact:** none ($0).
- **Schedule impact:** no milestone moves.

## If you refuse
Run nothing yet. We first take the refused part out of the documents (lists in change-proposal-3.md) and mark it here as withdrawn. Then you run CR-3, A1 and A2 for the rest.
- **"Without D4" (part A):** the gap must be closed another way before real emails go out.
- **"Without D5" (part B):** staff can't look up whom to call. We advise against opening the site like that.
- **Part C** comes out if you refuse X-db-destructive.

If all three are out, only A2 is left to run.

## Decision
**Not yet recorded.** To accept it, the owner runs `/factory-approve studio-booking CR-3`. To refuse a part, no command is needed: see "If you refuse". The edits are ready on the branch `design/change-proposal-3`. They take effect, and code for parts A and B is written, only after CR-3, A1 and A2 are recorded.
