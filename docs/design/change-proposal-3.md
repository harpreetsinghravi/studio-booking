# Change proposal 3: Studio Booking

2026-12-24, architect. The edits are ready on the branch `design/change-proposal-3` and take effect after your approval. Nothing here is in force yet.

## 1. Summary for the owner

Booking works (increment 2b). Its review left one gap that only a change to the approved design can close. The rest of this proposal brings documents in line with what is built and plans one small increment.

**The gap.** Ana and Ben share a computer. Ana has a class open in one tab, and Ben signs in in another. If Ana presses "Book a seat" at that moment, the seat can be booked for Ben. The page already checks who is signed in just before it books, so only a switch within the last seconds slips through. It is rare, but the page can't rule it out by itself. Joining a waitlist and changing one's name, phone or email address would have the same gap once they are built. Cancelling doesn't: the server already refuses to cancel somebody else's booking. No real person is at risk today: the app runs only on your Mac, with test data.

**Decisions**

| # | Question | Recommended | What changes for people | If you refuse |
|---|---|---|---|---|
| D1 | Let the page say whose account a change is meant for, and let the server refuse when someone else is signed in? | **Yes** | Almost nobody notices. In the rare case above nothing is booked or changed, and the page says "A different account is signed in" | A seat can still, rarely, be booked for the wrong person, and later a waitlist place, or one person's details saved in another's account. I advise against opening the site like that: you would have to accept the risk in writing before the release |
| D2 | Approve the wording as built on the class, sign-up, "Reset your password" and "Set your password" pages? | **Yes** | Nothing: these words are on the pages now | The pages go back to the older approved words, which are less clear and in a few places not true |
| D3 | Add one small increment before the waitlist: a smaller icon file, emails that look like the studio's, and a clearer page when someone reloads the "Set your password" page? | **Yes** | Pages with icons load less (the icon file is 4 MB today). Emails show the studio's name and a clear button. A reload no longer says "This link isn't valid" when the link still works | Icons and emails move to just before the release. The waitlist work then adds more plain emails to redo |

**For your information.** The teacher filter and price in the staff class list, which you approved in proposal 2, move from increment 2c to 3c. The approved plan allows this when 2c is full, and it is.

**Cost.** About **0.6 factory session**, one review pass included (0.3 to 1.1; judgement, not calibrated ⚠️): D1 0.15, D2 nothing to build, D3 0.45. The project goes from about 21.1 to about 21.7 expected sessions. That is inside the 16–22 you accepted, but close to its top: another change of this size would go over it. The price and the hosting cost stay $0. No new service or technology.

**When.** Increment 2c (My bookings, cancelling, roster) can be built now, without waiting for you, except D1. **The site must not open to customers before D1 is in.**

**Not seen yet.** The new state of the "Set your password" page, the new emails, and the "different account" message on My bookings and My account exist only as text. They will be checked on desktop and phone before they are merged.

**Approval:** **A2** (design) only. The requirements don't change, so there is no CR-3 and no new A1.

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

**Order of merging:** version 0.4.0 goes to `main` together with the code. `createMyBooking` is already built, so the contract gate would fail on the document alone ⚠️ (expected from how the gate compares, not tried).

### Effect on what is built

| Part | Change |
|---|---|
| Server | One filter for all state-changing `/me` requests. The header is declared on each operation, so that the runtime document matches the contract |
| `createMyBooking` (2b) | Gets the header; every existing answer stays |
| Class page | Sends the id of the person it is showing. On 409 `different-account` it asks again who is signed in and shows the message it already has, now with "You haven't been booked." It never resends by itself. SCR-02 also says what happens when nobody, or the same person again, is signed in, and when that can't be read |
| After a lost answer | The page reads the booking back, then asks once more who is signed in, and drops what it read unless it is still the same person. Otherwise Ana could be told that Ben's booking is hers |
| Later operations | Bring the header when they are built (2c, 3a, 4a, 4b) |

### Tests
1. **Server, each built operation:** own id → works as before; another customer's id, a staff id and an id that doesn't exist → the same 409 body apart from the correlation id, and no row or email changed; missing and malformed → 400.
2. **Order:** signed out → 401; staff → 403; missing CSRF token → 403 `csrf-token`; someone else's booking id with a wrong account id → 409, not 404; with the right one → 404 (AC-21.4 unchanged). A wrong account id together with an invalid body, a malformed path id, or a missing or stale `If-Match` → 409 each time.
3. **AC-18.8** stays as it is (a customer in the body → 400), plus Ben's id in the header of Ana's session → 409 and Ben holds nothing.
4. **None forgotten:** a test goes through all POST, PUT, PATCH and DELETE operations under `/me` and fails if one accepts a request without the header.
5. **Class page:** a switch after the last check, and one during the CSRF resend, still send the first person's id; the 409 shows the message; nothing is sent again; a switch during the read-back shows nobody else's booking. Each row of SCR-02's table "who is signed in now" has a test.
6. **Browser, real server:** two tabs, Ana and Ben. Ana's press is answered with 409 `different-account` (asserted on the response) and books nothing for either. The same 409 for cancelling: without the header it would be 404, so a test that only looks for "nothing changed" would prove nothing.
7. **Second press (4a, 4b; My bookings in 2c):** Ana's form is open, Ben signs in, Ana saves → 409, and form and entries are gone. The next save holds only Ben's data. Tested with equal versions of both profiles, where `If-Match` wouldn't help.

### What remains
- Staff actions name the customer, so the right person is booked. But a switch between two staff members in one browser could record the action under the wrong one. ⚠️ Acceptable for a small studio; the same header can be added later.
- Pages that only show data can be out of date for a moment after a switch. They change nothing.

### If D1 is refused
- **On this branch, before it is merged:** the header, its 400 and 409 answers and the slug come out of the contract, which becomes 0.3.1 with only the OI-I3 descriptions. The ADR-009 passages come out of `architecture.md`, `dev-plan.md` and SCR-02, 08 and 09. ADR-009 stays as "rejected".
- **OI-I4 stays open, and so does its A4 condition "account check".** The release then needs your written acceptance of the risk instead.

## 3. D2. Documents in line with what is built

The full replacement texts are in the page specs on this branch, taken from the built pages in `frontend/src`. No criterion changes: every sentence an AC fixes is still there word for word.

| Document | Issue | What the approved spec said | What it says now |
|---|---|---|---|
| Contract (`cancelMyBooking`, `cancelBookingForCustomer`) | Review of 2c, R1 | The answer 422 `booking-not-confirmed` was listed, not when it occurs | When the other side, or the cancelled class, has already cancelled the booking. As built in 2c |
| `architecture.md` §3.1 | Review of 2c, R2 | `booking` doesn't use `studio` | It does, for the studio's phone in "too late to cancel" (FR-38) |
| SCR-02 | OI-I2 | "Seat confirmed." | "Your seat is confirmed", with class, time, price and address |
| SCR-02 | OI-I2 | One error for everything: "Your booking has not been changed" | A table with one row per outcome: "Class full", "Not booked", "We're not sure yet", "Your seat is booked" |
| SCR-02 | OI-I2 | Second step without a question | "Book {title} on Sat 16 Jan, 10:00 AM EST?" |
| SCR-02 | OI-I2 | nothing | "A different account is signed in"; own booking not read yet or not readable |
| SCR-02 | OI-I5 | nothing | "This class has changed" (nothing sent, second press books) and "You've been signed out" |
| SCR-03 | OI-H1 | One sentence after "Send it again" | Five answers; none claims that an email was sent. "You already have an account" is a heading of its own |
| SCR-03 | built in 2b | nothing | "After you sign up, we'll take you back to {class}, if you open our email's link in this browser." |
| SCR-06 | OI-H1 | "a link that works for 60 minutes" | "We'll send you a link." and "The email says how long it works.": a new sign-up link works for 24 hours |
| SCR-07 | OI-H1 | "Welcome... Didn't sign up? Close this page." | "Someone used this address to sign up at Fig Street Pottery. If it was you, choose a password to finish. If not, close this page: nothing happens until a password is set." |
| SCR-07 | OI-H1 | Address in a read-only field; "We've sent a new link" | Address as text that wraps; answers that promise no email; staff signed in; "may already be set" for a first password; outline button on a replaced link |
| SCR-02, 03, 06, 07 | as built | Small differences | "the link is wrong"; the late warning is part of the question's accessible name; the card follows the article; label "Email address"; "Enter a new password" and "Enter the password again" |
| Contract | OI-I3 | `existingId` and `waitlistOpen` always there | "Absent when the database's own check refused" |

**Not copied from the build:** the interim sentences about cancelling, My bookings and the waitlist (OI-I1). The specs keep the approved words, such as "Cancel online until ...", and the pages return to them in 2c, 3a and 3b.

**Booking rules page** (also named in OI-H1): SCR-10 lists its topics, not its sentences, and they match. No edit.

**Already fixed:** the product owner asked for "We can't see a booking for you yet" in "This class has changed" after a lost answer. The code on this branch has it, and so has the spec.

**New text, not built yet:**
- SCR-07, "Open the link in your email again" (OI-H6, section 4).
- SCR-02, SCR-08 and SCR-09: "You haven't been booked.", "Nothing was cancelled." or "Nothing was changed." with "A different account is signed in" (D1).

## 4. D3. Small increment 2c-fix, and the plan

After 2c is merged and before 3a, as its own pull request. About 0.35 session, plus 0.1 for its review pass.

| Work | Issue | Done when |
|---|---|---|
| Icon file | OI-H2 | Only the icons in use are delivered; the build fails if one is missing. Ported to the factory pack |
| Email look | OI-H4 | Every template shares one layout: studio name, serif heading, one button, the link's address, phone, "If it wasn't you, ignore this email" as its own paragraph; no remote images. Sentences fixed by a criterion are unchanged, and the plain-text part stays |
| Reopened link page | OI-H6 | Without a link in the address: "Open the link in your email again. This page only works when it's opened from the link in our email. If you've already chosen a password, sign in." Nothing is sent to the server. A cut-off link still says "This link isn't valid" |

**`dev-plan.md`**
- §1.1: the cost line of this proposal.
- 2c: ADR-009 in the definition of done; D2 of proposal 2 out; about 1.0 session, the limit for one increment.
- New 2c-fix, with its tests.
- 3c: the page part of D2 of proposal 2; its API part is built. About 0.95 session.

**`slice-scope.yaml`: no change.** Neither move touches a story, criterion or operation: D2 of proposal 2 has none of its own, and 2c-fix adds none. As with 1a-fix, the gate runs 2c-fix with the scope of the increment before it (`increment: 2c`).

## 5. What can start now
- **2c, without waiting:** My bookings, cancelling, the roster, staff cancelling, the approved texts, and the small corrections. Moving the teacher filter is covered by the approved plan.
- **After approval:** D1. If 2c is ready before you answer, it can be merged without D1, and D1 becomes the first item of 2c-fix.
  Both sections of `dev-plan.md` say so.
- **In every case:** the site isn't opened to customers before D1 is in. This is the A4 condition "account check" in OI-I4.

## 6. Approval and files
**A2** covers every approved file changed here: `api/openapi.yaml`, `architecture.md` (§4.1, §4.3), `dev-plan.md`, and SCR-02, 03, 06, 07, 08, 09, 11 and 15 (in 11 and 15 only "2c" became "3c" for the teacher filter). New: ADR-009 and this proposal. `open-issues.md` gets a note. No file covered by A1 changes, and no requirement does, so neither A1 nor a CR-3 is needed ⚠️ (my reading: this repairs a defect, and the factory's rule is that defects are not change requests).

**Checked:** the contract passed the linter before the design critic's corrections; it needs one more run, because a description changed since. No test or gate has been run on these edits.
