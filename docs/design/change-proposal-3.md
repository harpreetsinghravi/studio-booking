# Change proposal 3: Studio Booking

2026-12-25, brought up to date on 2026-12-26, architect. The edits are ready on the branch `design/change-proposal-3` and take effect after your approval. Nothing here is in force yet.

## 1. Summary for the owner

Customers can book, cancel and join waitlists (2b, 2c and 3a, merged). Waitlists that close by themselves, capacity changes and cancelling a class are built, but not merged (3b). The reviews left two gaps that only a change to the approved design can close. The rest brings documents in line with what is built, settles the open points of 3a and 3b, and plans one small increment.

**Gap 1: the wrong person.** Ana and Ben share a computer. Ana has a class open in one tab, and Ben signs in in another. If Ana presses "Book a seat" or "Join the waitlist" at that moment, it can count for Ben. The page checks who is signed in just before it sends, so only a switch within the last seconds slips through, but the page can't rule it out by itself. Changing one's name, phone or email address would have the same gap once it is built. Cancelling and leaving don't: the server already refuses to touch somebody else's booking or place.

**Gap 2: a loop.** Someone with a script can book and cancel the same class without end. Every round sends up to two emails. Two accounts can do the same with a full class by cancelling and rejoining in turn.

No real person is at risk today: the app runs only on your Mac, with test data.

**Decisions**

| # | Question | Recommended | What changes for people | If you refuse |
|---|---|---|---|---|
| D1 | Let the page say whose account a change is meant for, and let the server refuse when someone else is signed in? | **Yes** | Almost nobody notices. In the rare case above nothing is booked or changed, and the page says "A different account is signed in" | A seat or a waitlist place can still, rarely, go to the wrong person, and later one person's details could be saved in another's account. I advise against opening the site like that: you would have to accept the risk in writing before the release |
| D2 | Approve the wording and layout as built on the schedule, class, sign-up, password and My bookings pages and in the back office (class list, class form, roster)? | **Yes** | They are on the pages now, or arrive with 3b. One exception: two waitlist labels differ from the words you approved; their tests missed it. We correct the pages and tests | The pages go back to the older approved words, which are less clear and in a few places not true |
| D3 | Add one small increment before the next one (3c): a smaller icon file, emails that look like the studio's, and a clearer page when someone reloads the "Set your password" page? | **Yes** | Pages with icons load less (the icon file is 4 MB today). Emails show the studio's name and a clear button. A reload no longer says "This link isn't valid" when the link still works | Icons and emails move to just before the release. Two more plain emails are then added and have to be redone |
| D4 | Limit how often one customer can book: 20 times an hour, and the same class 5 times in 24 hours? The same for joining waitlists, counted separately | **Yes** | **It changes your earlier answer to Q-11** ("no limit on how many different classes a customer books"): any number is still possible, just not more than 20 in one hour. Normal customers never meet the limit. Over it the page says when to try again and gives the phone number. Cancelling is never limited, and staff can still book for the customer once that is built | Someone could flood a mailbox and the class with bookings. It would then have to be settled another way before real emails go out |
| D5 | After staff cancel a class, let them still see who was booked or waiting, with email and phone? (CR-3, part B) | **Yes** | Staff can call somebody whose "Class cancelled" email didn't arrive. They see nobody they couldn't see before the cancellation, and nobody who had cancelled earlier | Staff can't look up whom to call. I advise against opening the site like that |
| D6 | Make three small corrections: the "No seat came free" email, the closing time in My bookings, and the page after being signed out? (section 6) | **Yes** | The email adds: "If one is free now, you can book it on the class page." My bookings says when a waitlist has closed. Someone signed out in the middle of booking reads "Sign in to see whether it went through." | The email is sometimes wrong. I advise against opening the site like that |

**Also part of what you approve: emails that are no longer true are not sent** (CR-3, part C). Example: "You have a seat", when the class has been cancelled meanwhile. "Class cancelled" is always sent. This stands or falls with your answer to the database question for 3b (X-db-destructive, a request of its own). If you refuse that one, part C comes out here too (list at the end of section 4).

**For your information.** The teacher filter and price in the staff class list, approved in proposal 2, move from 2c to 3c. The approved plan allows this.

**Cost.** About **0.95 factory session**, one review pass included (0.5 to 1.7; judgement, not calibrated ⚠️): D1 0.15, D2 nothing worth counting, D3 0.50 (three more emails exist now), D4 0.15, D5 0.10, D6 0.05. The project goes from about 21.1 to about 22.05 expected sessions, and **the range moves from the 16 to 22 you accepted to about 19 to 25**. The expected total is now just above the top you accepted. What brings it down: leaving out the optional stories (about 1.3 together, down to about 20.75). Refusing D5 saves only about 0.1 (21.95), and I advise against opening the site without it. The price and the hosting cost stay $0. No new service or technology.

**When.** 3b is finished first. Then everything here is built together as increment 2c-fix, before 3c; only the waiting people of a cancelled class come in 3c, with the waitlist on the roster. If 3b is merged before you answer, 3c may start. When your approval comes, it stops at the next clean commit until 2c-fix is merged. **The site must not open to customers before D1 is in, and no real emails go out before D4 is.**

**Not seen yet.** The new state of the "Set your password" page, the new emails, the "different account" message on My account, the "too many" messages, the roster of a cancelled class and the new sentence on the signed-out page exist only as text. They will be checked on desktop and phone before they are merged.

**Approval:** three, in this order: **CR-3** (the change request, `docs/client/changes/CR-3.md`: part A for D4, part B for D5, part C for the skipped emails), **A1** (the requirements, because CR-3 changes them) and **A2** (the design, for D1 to D6).

**If you refuse something,** tell us which, for example "without D4", and run nothing yet. It is first taken out of the documents (lists at the end of sections 2, 3, 4 and 6). Parts A and B of CR-3 can each be refused alone; you then run the same three approvals for the rest. CR-3 and A1 fall away only if all three parts do.

**To answer:** "accept all recommendations", or name the ones you want different.

---

## 2. D1. The page names the account, the server compares

**Source:** OI-I4; `.factory/reports/review-2b-code-security.md` (R1, R7); `.factory/reports/fix-2b-design.md`. **Decision record:** `adr/ADR-009-account-named-on-own-changes.md`. **Type:** defect against FR-26, FR-37 and AC-18.8; no story or criterion changes.

**Where the gap is real:** operations that name no record of the person: `createMyBooking` and `joinWaitlist` today, later `updateMyProfile` and `requestEmailChange`. Cancelling and leaving send Ana's own booking or entry id, which Ben's session already answers with 404 (AC-21.4, AC-27.3); closing an account needs its password. There the header only gives a clearer message, and keeps one rule for all.

### Three ways

| | Way | For | Against |
|---|---|---|---|
| A | **Header `X-Account-Id` on every state-changing `/me` request (chosen)** | One rule and one check for all seven operations, with or without a body. The generated client makes it compulsory. Clearly apart from what is being booked | Breaking for older clients |
| B | A field in the body | Visible in the request | Cancelling and leaving have no body today. A field with an account in a booking looks like the "customer" that AC-18.8 forbids |
| C | Bind the CSRF token to the account | No contract change | Doesn't work here: tabs share the CSRF cookie and the page reads it when it sends (`csrf-interceptor.ts`), so Ana's page would send Ben's token and pass |

### The rule
- The header holds the id of the account the form, list or dialog was **loaded for**, not of whoever is signed in at the press or when the request leaves.
- **After a 409 the page discards the form, list or dialog** and loads again for the person now signed in. Otherwise a second "Save" would send Ben's id with Ana's data and pass.
- The server only compares it with the session. It never uses it to choose a customer: booking *for* somebody stays impossible (AC-18.8, AC-26.8).
- **Different: 409, slug `different-account`,** "A different account is signed in, so nothing was changed." Missing or malformed: 400 `bad-request`.
- **Order, for all seven operations:** 401, then 403 (CSRF, role), then the header, then everything else: path ids, body, 428, 412. This works with a filter after Spring Security's authorization, before Spring MVC reads the request (ADR-009, "How").
- **It can't be used to test whether an account exists.** The value is never looked up. Every id but one's own gets the same answer, without an id or a name in it. The comparison comes before the booking is read, so it says nothing about booking ids either.

### Contract (`api/openapi.yaml`, 0.3.0 → 0.4.0, changelog entry included)
- New required header parameter `AccountId` (`X-Account-Id`, uuid) on seven operations. Four are built and change in 2c-fix: `createMyBooking`, `cancelMyBooking`, `joinWaitlist` and `leaveWaitlist`. `updateMyProfile`, `requestEmailChange` and `closeMyAccount` bring it when they are built.
- 409 added to `cancelMyBooking`, `leaveWaitlist`, `updateMyProfile` and `closeMyAccount`; 400 added to `cancelMyBooking` and `leaveWaitlist`. The other operations have them already.
- `different-account` added to the 409 response and to the list of slugs. For D1, no change to any body, table or migration.

**Breaking: yes,** for any older client. The only client is our own page, delivered with the server. A tab left open over the update gets 400 and says "Something went wrong, so your seat wasn't booked" until it is reloaded.

**Order of merging:** version 0.4.0 goes to `main` together with the code. The contract gate compares the fields of every built operation's answer, so with D6's new fields it would fail on the document alone. It doesn't compare headers or error answers; the tests below do (`ContractConformanceIT`, read, not run).

### Effect on what is built

| Part | Change |
|---|---|
| Server | One filter for all state-changing `/me` requests. The header is declared on each operation, so that the runtime document matches the contract |
| Class page | Sends the id of the person it is showing. On 409 `different-account` it asks again who is signed in and shows the message it already has, now with "You haven't been booked." It never resends by itself. SCR-02 also says what happens when nobody, or the same person again, is signed in, and when that can't be read |
| My bookings | Sends the id the list was loaded for; the same message with "Nothing was cancelled." |
| Joining and leaving a waitlist, on both pages | The same, with "Nothing was changed." |
| After a lost answer | The page reads the booking back, then asks once more who is signed in, and drops what it read unless it is still the same person. Otherwise Ana could be told that Ben's booking is hers |
| Later operations | Bring the header when they are built (4a, 4b) |

### Tests
1. **Server, each built operation:** own id → works as before; another customer's id, a staff id and an id that doesn't exist → the same 409 body apart from the correlation id, and no row or email changed; missing and malformed → 400.
2. **Order:** signed out → 401; staff → 403; missing CSRF token → 403 `csrf-token`; someone else's booking id with a wrong account id → 409, not 404; with the right one → 404 (AC-21.4 and AC-27.3 unchanged). A wrong account id together with an invalid body, a malformed path id, or a missing or stale `If-Match` → 409 each time.
3. **AC-18.8** stays as it is (a customer in the body → 400), plus Ben's id in the header of Ana's session → 409 and Ben holds nothing.
4. **None forgotten:** a test goes through all POST, PUT, PATCH and DELETE operations under `/me` and fails if one accepts a request without the header.
5. **Class page:** a switch after the last check, and one during the CSRF resend, still send the first person's id; the 409 shows the message; nothing is sent again; a switch during the read-back shows nobody else's booking. Each row of SCR-02's table "who is signed in now" has a test.
6. **Browser, real server:** two tabs, Ana and Ben. Ana's press is answered with 409 `different-account` (asserted on the response) and books nothing for either. The same for joining. The same 409 for cancelling: without the header it would be 404, so a test that only looks for "nothing changed" would prove nothing.
7. **Second press (My bookings now; 4a, 4b):** Ana's form is open, Ben signs in, Ana saves → 409, and form and entries are gone. The next save holds only Ben's data. Tested with equal versions of both profiles, where `If-Match` wouldn't help.

### What remains
- Staff actions name the customer, so the right person is booked. But a switch between two staff members in one browser could record the action under the wrong one. ⚠️ Acceptable for a small studio; the same header can be added later.
- Pages that only show data can be out of date for a moment after a switch. They change nothing.

### If D1 is refused
- **On this branch, before it is merged:** the header, its 400 and 409 answers and the slug come out of the contract; its version stays 0.4.0, without "breaking". The ADR-009 passages come out of `architecture.md`, `dev-plan.md` and SCR-02, 08 and 09. ADR-009 stays as "rejected".
- **OI-I4 stays open, and so does its A4 condition "account check".** The release then needs your written acceptance of the risk instead.

## 3. D4. A limit on bookings per customer

**Source:** OI-J1 (security review of 2c, R3). **Decision record:** `adr/ADR-007-abuse-limits-in-memory.md`, point 5. **Change request:** `docs/client/changes/CR-3.md`, part A. **Built in** 2c-fix, for waitlists too: 3a was merged without the limit; **A4 condition "booking limit"**: before real email goes out.

- **Numbers:** 20 bookings in any 60 minutes, and 5 of the same class in any 24 hours, per customer. Cancelled ones count; bookings by staff, promotions and refused tries don't. ⚠️ Judgement: a customer who books a whole season stays below 20, and nobody changes their mind about one class five times a day.
- **Joining a waitlist** (`joinWaitlist`) has the same numbers in a count of its own. Otherwise two accounts could cancel and rejoin a full class in turn, each cancellation giving the other the seat. The promotion itself is never limited (FR-44).
- **Cancelling is never refused** (FR-37). Every cancellation needs a booking or a waitlist place, so the two limits cover it.
- **Emails left:** each own booking or waitlist place leads to at most two. One account can start at most 80 an hour, and at most 20 a day through one class. Waitlist places joined earlier can still be promoted later, all together (ADR-007).
- **Answer:** 429 with the existing `rate-limited` problem and `Retry-After`. It comes last, after "already booked", "full", "started" and "cancelled". Additive in the contract.
- **The page** (SCR-02): "Not booked", "You've booked very often in a short time, so your seat wasn't booked. Try again in {n} minutes, or call (212) 555-0147." Over an hour: "in about {n} hours".
- **Where it counts:** the booking rows themselves, not the in-memory `AbuseLimiter`. The SRS keeps rate-limit counters for an hour at most, and one window is a day; a restart would also clear them. The rows are there already, so there is no migration and nothing new is stored. The booking locks the customer's account row first, so simultaneous requests can't pass the limit together. The count has a lower time bound only, because a parallel booking can carry a slightly later time (ADR-007).

**Why it needs CR-3 and A1.** FR-26 promises a seat to every customer who may book, and FR-40 a waitlist place, both without this exception. And you accepted "no limit on how many different classes a customer books" (Q-11). So the limit goes into NFR-12, with a reference in FR-26 and FR-40 for the customer's own requests only; what staff book for a customer (FR-72) isn't limited. Two criteria are added, AC-18.10 (booking) and AC-26.10 (joining), both built in 2c-fix (with D5's two: 196 before, 200 after). When both limits apply, the later time counts. No existing criterion changes, because none comes near the numbers.

**Tests** (server with a fixed clock): the 20th booking in an hour passes, the 21st gets 429 with the right `Retry-After`; at 59:59 refused, at 60:00 accepted; the same for the 5th and 6th of one class around 24 hours, across a clock change too; a refusal leaves no row, email or activity date and doesn't lengthen the wait; staff bookings don't count; another customer isn't affected; cancelling at the limit works; already booked and full come before 429; two simultaneous requests at 19 for different classes → one passes, also when the one that commits first carries the later `booked_at` (`BookingLimitConcurrencyIT`). Page: both texts, a missing `Retry-After`, "Try again". For joining: `WaitlistJoinLimitIT`, with the two accounts that cancel and rejoin in turn (`dev-plan.md`).

**If D4 is refused,** this comes out before you approve anything:
- **Requirements:** the CR-3 sentences in NFR-12, FR-26 and FR-40, in `SRS.md` (Q-11, security row, counters row, counts), the note at Q-11 in `open-questions.md`, the CR-3 sentence in ASSUMPTION-09 (`assumptions.md`, `SRS.md`), AC-18.10 and AC-26.10 with NFR-12 in the traces of US-18 and US-26, and the part A rows of the changelog. In `CR-3.md`, part A is marked as withdrawn.
- **Plan:** both criteria in `slice-scope.yaml` and `dev-plan.md`, with the counts (two fewer in total and Must; 15 carried, 2c 15, 3a 24, slice 2 48, slice 3 one fewer), and the ranges in SCR-02's story line.
- **Design:** the 429 of `createMyBooking` and `joinWaitlist` with its texts in the contract; point 5 of ADR-007 and its mentions in `architecture.md`, `data-model.md`, SCR-02 and `dev-plan.md` (`WaitlistJoinLimitIT` too).
- OI-J1 and its A4 condition stay open.

## 4. D2. Documents in line with what is built

The full replacement texts are in the page specs on this branch, taken from the built pages in `frontend/src`. Those of 3b come from its branch (57e7ef3); if a text there still changes before the merge, its page spec follows. No existing criterion changes. Two sentences fixed by a criterion are not on the pages word for word since 3a: "Waitlist position 2" (AC-20.1) and "You're number 1 on the waitlist" for somebody already waiting (AC-27.1). The specs keep the criteria's words, and 2c-fix corrects the pages and the tests that missed it.

| Document | Issue | What the approved spec said | What it says now |
|---|---|---|---|
| Contract | 2c review R1; OI-I3 | `booking-not-confirmed` listed without its case; `existingId` and `waitlistOpen` always there | When the other side, or the cancelled class, has already cancelled the booking; "Absent when the database's own check refused" |
| `architecture.md` §3.1 | 2c review, R2 | `booking` doesn't use `studio` | It does, for the phone in "too late to cancel" (FR-38) |
| SCR-01 | 2c | "Cancel online up to 24 hours before" in the introduction | In the small print: "You can cancel online until 24 hours before a class; after that, call the studio on ..."; cancelled rows also say "Not taking place" |
| SCR-02 | OI-I2 | "Seat confirmed.", one error for everything, a second step without a question | "Your seat is confirmed", one row per outcome, "Book {title} on Sat 16 Jan, 10:00 AM EST?", a different account, own booking not readable |
| SCR-02 | OI-I5 | nothing | "This class has changed" (nothing sent, second press books) and "You've been signed out" |
| SCR-02, 08 | 2c | "Your seat will go to someone else."; one success and one refusal | "Your seat goes to the first person on the waitlist. If nobody is waiting, others can book it. You may not get it back." (since 3a); twelve outcomes with heading and text; the chip "Not checked" |
| SCR-08 | 2c | Price in the row; "Seat confirmed" banner | Neither; "Past class"; the year on past rows; "Changed your mind? See {title} to book again while seats are left." |
| SCR-02, 08, G3 | OI-L1 | "We'll email you if a seat comes free"; leaving asked in place | "If a seat comes free, we book it for you. We don't ask first; we email you."; leaving asks in a dialog, "If you join again, you go to the end of the list."; its outcomes with heading and text |
| SCR-13 | OI-L1, M1 | The question names the next person waiting; "Jo Mbeki moved up"; one sentence before cancelling a class | No name, and the time when the waitlist closes; who moved up isn't said; the class's time, "They lose their seats and waitlist places. This can't be undone.", asked again if the numbers changed |
| SCR-11, 12 | OI-M1 | List as a table from 860 px; no "Delete" once a class has had a booking; "2 people from the waitlist now have seats and were emailed." | Cards below 68.75em (1100 px), because the table cut a button at 1024; "Delete" refuses and offers "Cancel class"; "Capacity saved. 10 booked, 1 waiting." |
| ADR-001 §6, `data-model.md`, `architecture.md` §5 | OI-M2 | Nothing | A class moved to another start takes a waitlist again; only one with nobody booked or waiting can be moved |
| FR-53, NFR-28; ADR-005, `data-model.md` | OI-M5 | Every email is sent or fails; FR-47 to FR-50 say "shall email" | An unsent email that is no longer true ends as `SKIPPED`. Kept 30 days like the others (CR-3, part C; below) |
| SCR-13 | OI-J3, 2c | Cards below 860 px; order not stated | Cards below 68.75em (1100 px; 1024 before 3b); order by customer name; "2 / 6 booked"; "Keep booking"; seven outcomes; "We can't find that class" |
| `_shared.md` G3, G7 | OI-J3, 2c | A disabled cancel button after the deadline; focus on the safest button | No button, only the reason and the phone ("To cancel, call the studio on ..." in My bookings, "Please call the studio on ..." on the class page); a question that doesn't fit its window opens at its title |
| SCR-03 | OI-H1 | One sentence after "Send it again" | Five answers; none claims that an email was sent; "After you sign up, we'll take you back to {class} ..." |
| SCR-06 | OI-H1 | "a link that works for 60 minutes" | "We'll send you a link." and "The email says how long it works." |
| SCR-07 | OI-H1 | "Welcome... Didn't sign up? Close this page."; address in a field; "We've sent a new link" | "Someone used this address to sign up at Fig Street Pottery. If it was you, ..."; address as text; answers that promise no email |
| SCR-02, 03, 06, 07 | as built | Small differences | Labels, empty-field messages, "the link is wrong", the card after the article |

**Not copied from the build:** nothing is left of the interim sentences of OI-I1 once 3b is merged, except the reason line on the roster until 3c (SCR-13). SCR-10 needs no edit: it lists topics, not sentences.

**New text, not built yet:** the sentences of D5 and D6 (section 6); SCR-07 "Open the link in your email again" (D3); "You haven't been booked.", "Nothing was cancelled." or "Nothing was changed." with "A different account is signed in" where the page doesn't say it yet (D1); the limit's message (D4).

**If X-db-destructive is refused,** the skipping leaves the code of 3b (its own request), and part C comes out here:
- **Requirements:** the CR-3 sentence in FR-53, "or are skipped" in NFR-28 and ASSUMPTION-33, "or skipped" in the outbox row of `SRS.md` §4.1, and the part C rows of the changelog. In `CR-3.md`, part C is marked as withdrawn.
- **Design:** the `SKIPPED` paragraph and "or skipped" in ADR-005; in `data-model.md` the value in both checks, the `last_error` note, the migration row and "or skipped" under retention; the sentence in `architecture.md` §8; the migration in `dev-plan.md` (3b and §13).
- An outdated email can then still arrive after a mail outage, and OI-M5 is closed.

## 5. D3. Increment 2c-fix, and the plan

D1 first, then D4, then the three below, then D5 and D6, as one pull request: about 0.85 session, plus 0.1 for its review pass.

| Work | Issue | Done when |
|---|---|---|
| Icon file | OI-H2 | Only the icons in use are delivered; the build fails if one is missing. Ported to the factory pack |
| Email look | OI-H4 | Every template (eight by now) shares one layout: studio name, serif heading, one button, the link's address, phone, "If it wasn't you, ignore this email" as its own paragraph; no remote images. Sentences fixed by a criterion are unchanged, and the plain-text part stays |
| Reopened link page | OI-H6 | Without a link in the address: "Open the link in your email again. This page only works when it's opened from the link in our email. If you've already chosen a password, sign in." Nothing is sent to the server. A cut-off link still says "This link isn't valid" |

- **Order (`dev-plan.md`):** 3b, 2c-fix, 3c. 3b is merged under the contract now in force. Only while this approval is open may 3c start before 2c-fix; it then stops at the next clean commit until 2c-fix is merged.
- **3c** takes the teacher filter and price; about 0.95 session.
- **`slice-scope.yaml`:** the file is approved with A2. It gains AC-18.10 under 2c and AC-26.10 under 3a (D4), AC-31.5 under 3b and AC-32.4 under 3c (D5). No story, existing criterion or operation moves. The gate runs 2c-fix with `increment: 3b`, which includes the first three. These documents must not reach `main` before the code, or the gate would miss their tests.
- **OI-J2** was a duplicate and is joined with OI-B18.

## 6. D5 and D6. Open points of 3a and 3b

D5 is OI-M4; D6 is OI-L2, L6, L10 (first part) and M3. All contract changes are additive and part of 0.4.0. **OI-L8 and OI-L9** (a message that named a missing button; a mouse click beside "Leave waitlist") were built and tested in 3b: no work is left.

| Issue | Recommendation | Built in |
|---|---|---|
| OI-L2, L10 (first part): My bookings works out by itself when a waitlist closes, and can't say that it has closed | **Do it.** `promotionCutoff` in `ClassRef` (so in `MyWaitlistEntry.classInfo`) and in the roster's `classInfo`, which has the same workaround. The time alone doesn't tell whether it has passed, because the device's clock isn't trusted (ADR-003). So `MyWaitlistEntry` also gets `waitlistOpen`, the server's word | 2c-fix |
| OI-L6: the signed-out page doesn't say whether an action went through | **Do it.** SCR-17: "Sign in to see whether it went through.", only when an action was under way | 2c-fix |
| OI-M3: "No seat came free" can be untrue | **Do it, before real customers.** "No seat came free before the waitlist closed. If one is free now, you can book it on the class page." Heading and subject stay as AC-29.1 has them | 2c-fix |
| OI-M4: the roster of a cancelled class is empty | **Do it, before real customers** (below) | Booked people 2c-fix, waiting people 3c |
| OI-L4: how many are waiting, before joining | **Leave it out.** The number appears on joining, and leaving is one press; no criterion needs it | - |
| OI-L5: mark one's own classes on the schedule | **Leave it, accept as built.** It costs a second read on the busiest page; the class page and My bookings show the real state | - |
| OI-L10 (second part): one class both "Booked" and "Waitlist closed, no seat" | **Leave it.** Both are true, and AC-29.3 and AC-29.4 ask for them | - |
| OI-M1: "Review cancelling" instead of "Cancel class" on the refused delete | **Keep "Cancel class".** One name for one action, and it opens a question first | - |

**D5 (OI-M4) and privacy**
- **What:** `getRoster` of a cancelled class returns the bookings that were cancelled together with it; `getClassWaitlist` does the same for the places. No new field: `classInfo.status` says that the class is cancelled. The page leaves out "Seats" and "Waiting", which would both say 0. The approved SCR-13 already expected these people; the approved contract didn't.
- **Why:** an email can fail, and then somebody turns up. Preventing that is the point of US-31.
- **Who sees it:** teachers and admins, one class at a time, as on every roster (FR-90). No list, no export, no search. Customers get 403.
- **Not returned:** anyone who had cancelled or left before. That was their own decision, and there is nothing to call about.
- **How long:** nothing new is stored. As on every roster, the identity goes 24 months after the class (FR-86), or at once when the account is closed ("Former customer"). A shorter time only for cancelled classes would be a rule of its own; not worth it.
- **Requirements (CR-3, part B):** the approved ones name only Confirmed bookings and Waiting entries. FR-67, FR-68, RULE-11 and "Roster" in the glossary now include the people whose booking or place the class cancellation ended. New: AC-31.5 (booked, 2c-fix) and AC-32.4 (waiting, 3c). FR-90 stays as it is.
- **Privacy notice:** "the people booked on it" also names those waiting, and those of a cancelled class. It stays a draft for the lawyer.

**If D5 is refused,** part B comes out:
- **Requirements:** the CR-3 sentences in FR-67, FR-68, RULE-11 and the glossary, AC-31.5 and AC-32.4 with FR-67 and RULE-11 in the traces of US-31, the counts in `SRS.md`, and the part B rows of the changelog. In `CR-3.md`, part B is marked as withdrawn.
- **Plan:** both criteria in `slice-scope.yaml` and `dev-plan.md`, with the counts (two fewer in total and Must; 3b 14, 3c 18, slice 3 two fewer).
- **Design:** the descriptions of `getRoster` and `getClassWaitlist` with the changelog line; the sentence in `architecture.md` §4.3; the index note in `data-model.md`; the cancelled class in SCR-13, whose list stays empty.
- OI-M4 stays open, marked "before real customers".

**If D6 is refused:** the three fields (`promotionCutoff` twice, `waitlistOpen`) and the "from 2c-fix" sentences about them in SCR-08 and 13, the row in SCR-17 and the email's sentence in `architecture.md` §8 come out. OI-L2, L6, L10 and M3 stay open, M3 marked "before real customers".

## 7. Approval and files
In this order:
1. **CR-3:** `docs/client/changes/CR-3.md`: part A (D4), part B (D5), part C (skipped emails).
2. **A1:** `docs/spec/02-requirements.md` (A: NFR-12, FR-26, FR-40; B: FR-67, FR-68, RULE-11; C: FR-53, NFR-28), `04-user-stories.md` (A: AC-18.10, AC-26.10; B: AC-31.5, AC-32.4), `assumptions.md` (A: ASSUMPTION-09; C: ASSUMPTION-33), `SRS.md`, `open-questions.md` (A: the note at Q-11) and `CHANGELOG.md`.
3. **A2:** the design, for D1 to D6.

**A2** covers every approved design file changed here: `api/openapi.yaml`, `architecture.md`, `data-model.md`, `dev-plan.md`, `slice-scope.yaml`, `ux/pages/_shared.md`, and SCR-01, 02, 03, 06, 07, 08, 09, 11, 12, 13, 15 and 17 (in 15 only "2c" became "3c"). Also changed: ADR-001, ADR-005, ADR-007, ADR-009 (new), `open-issues.md` and this proposal. D1 repairs a defect and needs no change request.

**Checked:** the version of 25 December passed the contract linter and both critics. Both critics passed the first update of 26 December with findings (S1 to S5, E1 to E8), which are worked in here. This final text: design critic round 2 (26 December): E1 to E8 closed, passed with one finding, this line; spec critic round 2: passed, S1 to S5 closed. No test or gate has been run on these edits.
