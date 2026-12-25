# Change proposal 3: Studio Booking

2026-12-25, architect. The edits are ready on the branch `design/change-proposal-3` and take effect after your approval. Nothing here is in force yet.

## 1. Summary for the owner

Customers can book and cancel, and staff see who is booked (increments 2b and 2c). The reviews left two gaps that only a change to the approved design can close. The rest brings documents in line with what is built and plans one small increment.

**Gap 1: the wrong person.** Ana and Ben share a computer. Ana has a class open in one tab, and Ben signs in in another. If Ana presses "Book a seat" at that moment, the seat can be booked for Ben. The page checks who is signed in just before it books, so only a switch within the last seconds slips through, but the page can't rule it out by itself. Joining a waitlist and changing one's name, phone or email address would have the same gap once they are built. Cancelling doesn't: the server already refuses to cancel somebody else's booking.

**Gap 2: a loop.** Someone with a script can book and cancel the same class without end. Every round sends two emails.

No real person is at risk today: the app runs only on your Mac, with test data.

**Decisions**

| # | Question | Recommended | What changes for people | If you refuse |
|---|---|---|---|---|
| D1 | Let the page say whose account a change is meant for, and let the server refuse when someone else is signed in? | **Yes** | Almost nobody notices. In the rare case above nothing is booked or changed, and the page says "A different account is signed in" | A seat can still, rarely, be booked for the wrong person, and later a waitlist place, or one person's details saved in another's account. I advise against opening the site like that: you would have to accept the risk in writing before the release |
| D2 | Approve the wording and layout as built on the schedule, class, sign-up, password, My bookings and roster pages? | **Yes** | Nothing: they are on the pages now | The pages go back to the older approved words, which are less clear and in a few places not true |
| D3 | Add one small increment before the waitlist: a smaller icon file, emails that look like the studio's, and a clearer page when someone reloads the "Set your password" page? | **Yes** | Pages with icons load less (the icon file is 4 MB today). Emails show the studio's name and a clear button. A reload no longer says "This link isn't valid" when the link still works | Icons and emails move to just before the release. The waitlist work then adds more plain emails to redo |
| D4 | Limit how often one customer can book: 20 times an hour, and the same class 5 times in 24 hours? | **Yes** | Normal customers never meet it. Over the limit the page says when to try again and gives the phone number. Cancelling is never limited, and staff can still book for the customer once that is built | Someone could flood a mailbox and the class with bookings. It would then have to be settled another way before real emails go out |

**For your information.** The teacher filter and price in the staff class list, approved in proposal 2, move from 2c to 3c. The approved plan allows this.

**Cost.** About **0.75 factory session**, one review pass included (0.4 to 1.4; judgement, not calibrated ⚠️): D1 0.15, D2 nothing to build, D3 0.45, D4 0.15. The project goes from about 21.1 to about **21.9 expected sessions**. That is inside the 16 to 22 you accepted, **with nothing to spare**: the next change goes over it, unless something is left out. The optional stories are worth about 1.3 sessions. The price and the hosting cost stay $0. No new service or technology.

**When.** D1, D3 and D4 are built together as increment 2c-fix, right after your approval. Until then the work goes on with the waitlist. **The site must not open to customers before D1 is in, and no real emails go out before D4 is.**

**Not seen yet.** The new state of the "Set your password" page, the new emails, the "different account" message on My account and the "too many bookings" message exist only as text. They will be checked on desktop and phone before they are merged.

**Approval:** **A2** (design) only. No text of the requirements changes, so there is no CR-3 and no new A1. For D4 this is my reading; section 3 gives the reason.

**To answer:** "accept all recommendations", or name the ones you want different.

---

## 2. D1. The page names the account, the server compares

**Source:** OI-I4; `.factory/reports/review-2b-code-security.md` (R1, R7); `.factory/reports/fix-2b-design.md`. **Decision record:** `adr/ADR-009-account-named-on-own-changes.md`. **Type:** defect against FR-26, FR-37 and AC-18.8; no story or criterion changes.

**Where the gap is real:** operations that name no record of the person: `createMyBooking` today, then `joinWaitlist`, `updateMyProfile` and `requestEmailChange`. Cancelling and leaving send Ana's own booking or entry id, which Ben's session already answers with 404 (AC-21.4, AC-27.3); closing an account needs its password. There the header only gives a clearer message, and keeps one rule for all.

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
- New required header parameter `AccountId` (`X-Account-Id`, uuid) on `createMyBooking`, `cancelMyBooking`, `joinWaitlist`, `leaveWaitlist`, `updateMyProfile`, `requestEmailChange` and `closeMyAccount`.
- 409 added to `cancelMyBooking`, `leaveWaitlist`, `updateMyProfile` and `closeMyAccount`; 400 added to `cancelMyBooking` and `leaveWaitlist`. The other operations have them already.
- `different-account` added to the 409 response and to the list of slugs. No change to any body, table or migration.

**Breaking: yes,** for any older client. The only client is our own page, delivered with the server. A tab left open over the update gets 400 and says "Something went wrong, so your seat wasn't booked" until it is reloaded.

**Order of merging:** version 0.4.0 goes to `main` together with the code. `createMyBooking` and `cancelMyBooking` are already built, so the contract gate would fail on the document alone ⚠️ (expected from how the gate compares, not tried).

### Effect on what is built

| Part | Change |
|---|---|
| Server | One filter for all state-changing `/me` requests. The header is declared on each operation, so that the runtime document matches the contract |
| Class page | Sends the id of the person it is showing. On 409 `different-account` it asks again who is signed in and shows the message it already has, now with "You haven't been booked." It never resends by itself. SCR-02 also says what happens when nobody, or the same person again, is signed in, and when that can't be read |
| My bookings | Sends the id the list was loaded for; the same message with "Nothing was cancelled." |
| After a lost answer | The page reads the booking back, then asks once more who is signed in, and drops what it read unless it is still the same person. Otherwise Ana could be told that Ben's booking is hers |
| Later operations | Bring the header when they are built (3a, 4a, 4b) |

### Tests
1. **Server, each built operation:** own id → works as before; another customer's id, a staff id and an id that doesn't exist → the same 409 body apart from the correlation id, and no row or email changed; missing and malformed → 400.
2. **Order:** signed out → 401; staff → 403; missing CSRF token → 403 `csrf-token`; someone else's booking id with a wrong account id → 409, not 404; with the right one → 404 (AC-21.4 unchanged). A wrong account id together with an invalid body, a malformed path id, or a missing or stale `If-Match` → 409 each time.
3. **AC-18.8** stays as it is (a customer in the body → 400), plus Ben's id in the header of Ana's session → 409 and Ben holds nothing.
4. **None forgotten:** a test goes through all POST, PUT, PATCH and DELETE operations under `/me` and fails if one accepts a request without the header.
5. **Class page:** a switch after the last check, and one during the CSRF resend, still send the first person's id; the 409 shows the message; nothing is sent again; a switch during the read-back shows nobody else's booking. Each row of SCR-02's table "who is signed in now" has a test.
6. **Browser, real server:** two tabs, Ana and Ben. Ana's press is answered with 409 `different-account` (asserted on the response) and books nothing for either. The same 409 for cancelling: without the header it would be 404, so a test that only looks for "nothing changed" would prove nothing.
7. **Second press (My bookings now; 4a, 4b):** Ana's form is open, Ben signs in, Ana saves → 409, and form and entries are gone. The next save holds only Ben's data. Tested with equal versions of both profiles, where `If-Match` wouldn't help.

### What remains
- Staff actions name the customer, so the right person is booked. But a switch between two staff members in one browser could record the action under the wrong one. ⚠️ Acceptable for a small studio; the same header can be added later.
- Pages that only show data can be out of date for a moment after a switch. They change nothing.

### If D1 is refused
- **On this branch, before it is merged:** the header, its 400 and 409 answers and the slug come out of the contract, whose version becomes 0.3.1. The ADR-009 passages come out of `architecture.md`, `dev-plan.md` and SCR-02, 08 and 09. ADR-009 stays as "rejected".
- **OI-I4 stays open, and so does its A4 condition "account check".** The release then needs your written acceptance of the risk instead.

## 3. D4. A limit on bookings per customer

**Source:** OI-J1 (security review of 2c, R3). **Decision record:** `adr/ADR-007-abuse-limits-in-memory.md`, point 5. **Built in** 2c-fix; **A4 condition "booking limit"**: before real email goes out.

- **Numbers:** 20 bookings in any 60 minutes, and 5 of the same class in any 24 hours, per customer. Cancelled ones count; bookings by staff, promotions and refused tries don't. ⚠️ Judgement: a customer who books a whole season stays below 20, and nobody changes their mind about one class five times a day. At most 40 emails an hour are left.
- **Cancelling is never refused** (FR-37). Every cancellation needs a booking, so the limit on bookings covers both.
- **Answer:** 429 with the existing `rate-limited` problem and `Retry-After`. It comes last, after "already booked", "full", "started" and "cancelled". Additive in the contract.
- **The page** (SCR-02): "Not booked", "You've booked very often in a short time, so your seat wasn't booked. Try again in {n} minutes, or call (212) 555-0147." Over an hour: "in about {n} hours".
- **Where it counts:** the booking rows themselves, not the in-memory `AbuseLimiter`. The SRS keeps rate-limit counters for an hour at most, and one window is a day; a restart would also clear them. The rows are there already, so there is no migration and nothing new is stored. The booking locks the customer's account row first, so simultaneous requests can't pass the limit together.

**Why A2 is enough ⚠️ (my reading).** NFR-12 lists limits that must exist; it doesn't say there are no others. The limit per connection on sign-ups was approved in the same way, in the design only (ADR-007). No criterion comes near the numbers. Read strictly, FR-26 promises a seat to every customer who may book, without this exception. If you want it written there, that is a new A1. I suggest adding it to NFR-12 the next time the requirements are opened (noted in OI-J1).

**Tests** (server with a fixed clock): the 20th booking in an hour passes, the 21st gets 429 with the right `Retry-After`; at 59:59 refused, at 60:00 accepted; the same for the 5th and 6th of one class around 24 hours, across a clock change too; a refusal leaves no row, email or activity date and doesn't lengthen the wait; staff bookings don't count; another customer isn't affected; cancelling at the limit works; already booked and full come before 429; two simultaneous requests at 19 for different classes → one passes. Page: both texts, a missing `Retry-After`, "Try again".

**If D4 is refused:** the 429 comes out of `createMyBooking`, and point 5 out of ADR-007 with its mentions in `architecture.md`, `data-model.md`, SCR-02 and `dev-plan.md`. OI-J1 and its A4 condition stay open.

## 4. D2. Documents in line with what is built

The full replacement texts are in the page specs on this branch, taken from the built pages in `frontend/src`. No criterion changes: every sentence an AC fixes is still there word for word.

| Document | Issue | What the approved spec said | What it says now |
|---|---|---|---|
| Contract | 2c review R1; OI-I3 | `booking-not-confirmed` listed without its case; `existingId` and `waitlistOpen` always there | When the other side, or the cancelled class, has already cancelled the booking; "Absent when the database's own check refused" |
| `architecture.md` §3.1 | 2c review, R2 | `booking` doesn't use `studio` | It does, for the phone in "too late to cancel" (FR-38) |
| SCR-01 | 2c | "Cancel online up to 24 hours before" in the introduction | In the small print: "You can cancel online until 24 hours before a class; after that, call the studio on ..." |
| SCR-02 | OI-I2 | "Seat confirmed.", one error for everything, a second step without a question | "Your seat is confirmed", one row per outcome, "Book {title} on Sat 16 Jan, 10:00 AM EST?", a different account, own booking not readable |
| SCR-02 | OI-I5 | nothing | "This class has changed" (nothing sent, second press books) and "You've been signed out" |
| SCR-02, 08 | 2c | "Your seat will go to someone else."; one success and one refusal | "Your seat becomes free for others to book. You can book again only while seats are left."; twelve outcomes with heading and text; the chip "Not checked" |
| SCR-08 | 2c | Price in the row; "Seat confirmed" banner | Neither; "Class started" and "Class finished"; the year on past rows; "Changed your mind? See {title} to book again while seats are left." |
| SCR-13 | OI-J3, 2c | Cards below 860 px; order not stated | Cards below 64em (1024 px); order by customer name; "Keep booking"; seven outcomes; "We can't find that class" |
| `_shared.md` G3, G7 | OI-J3, 2c | A disabled cancel button after the deadline; focus on the safest button | No button, only the reason and the phone; a question that doesn't fit its window opens at its title |
| SCR-03 | OI-H1 | One sentence after "Send it again" | Five answers; none claims that an email was sent; "After you sign up, we'll take you back to {class} ..." |
| SCR-06 | OI-H1 | "a link that works for 60 minutes" | "We'll send you a link." and "The email says how long it works." |
| SCR-07 | OI-H1 | "Welcome... Didn't sign up? Close this page."; address in a field; "We've sent a new link" | "Someone used this address to sign up at Fig Street Pottery. If it was you, ..."; address as text; answers that promise no email |
| SCR-02, 03, 06, 07 | as built | Small differences | Labels, empty-field messages, "the link is wrong", the card after the article |

**Not copied from the build:** the interim sentences that are left (OI-I1): the waitlist until 3a, cancelling a class until 3b. SCR-10 needs no edit: it lists topics, not sentences.

**New text, not built yet:** SCR-07 "Open the link in your email again" (D3); "You haven't been booked.", "Nothing was cancelled." or "Nothing was changed." with "A different account is signed in" where the page doesn't say it yet (D1); the limit's message (D4).

## 5. D3. Increment 2c-fix, and the plan

D1 first, then D4, then the three below, as one pull request: about 0.65 session, plus 0.1 for its review pass.

| Work | Issue | Done when |
|---|---|---|
| Icon file | OI-H2 | Only the icons in use are delivered; the build fails if one is missing. Ported to the factory pack |
| Email look | OI-H4 | Every template shares one layout: studio name, serif heading, one button, the link's address, phone, "If it wasn't you, ignore this email" as its own paragraph; no remote images. Sentences fixed by a criterion are unchanged, and the plain-text part stays |
| Reopened link page | OI-H6 | Without a link in the address: "Open the link in your email again. This page only works when it's opened from the link in our email. If you've already chosen a password, sign in." Nothing is sent to the server. A cut-off link still says "This link isn't valid" |

- **Order with 3a (`dev-plan.md`):** once this is approved, 2c-fix comes first. Only while the approval is open may 3a (waitlist) start before it, server first. When the approval comes, 3a stops at the next clean commit until 2c-fix is merged.
- **3c** takes the teacher filter and price; about 0.95 session.
- **`slice-scope.yaml`: no change.** No story, criterion or operation moves. As with 1a-fix, the gate runs 2c-fix with `increment: 2c`.
- **OI-J2** was a duplicate and is joined with OI-B18.

## 6. Approval and files
**A2** covers every approved file changed here: `api/openapi.yaml`, `architecture.md`, `data-model.md` (one index note), `dev-plan.md`, `ux/pages/_shared.md`, and SCR-01, 02, 03, 06, 07, 08, 09, 11, 13 and 15 (in 11 and 15 only "2c" became "3c"). Also changed: ADR-007, ADR-009 (new), `open-issues.md` and this proposal. No file covered by A1 changes. D1 repairs a defect, and D4 is a protection from the threat model; neither is a change request ⚠️ (my reading).

**Not checked:** the contract needs a linter run, because it changed today. The design critic saw D1 to D3 but not D4 or the 2c texts. No test or gate has been run on these edits.
