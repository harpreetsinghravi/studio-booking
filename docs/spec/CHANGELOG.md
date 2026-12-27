# Changes to the approved specification

## CR-3, 2026-12-25 (awaiting approval; CR-2 before it)
Reasons and options: `docs/design/change-proposal-3.md` §3, §4 and §6. Change request: `docs/client/changes/CR-3.md`. Parts B and C were added on 2026-12-26. Rows without a part belong to part A.

| Id | Change | Built in |
|---|---|---|
| NFR-12 | A customer's own bookings: at most 20 in 60 minutes and 5 of the same class in 24 hours. Their own waitlist joins: the same, counted separately. Cancelling, leaving, staff bookings and promotions are not limited | 2c-fix |
| FR-26, FR-40 | They name the limit of NFR-12, for the customer's own requests only | 2c-fix |
| Q-11 | Note: any number of different classes, but not more than 20 in one hour | 2c-fix |
| ASSUMPTION-09 | Rejoining a waitlist and rebooking stay within the limits of NFR-12 | 2c-fix |
| AC-18.10 | New: the 21st own booking in 60 minutes, or the 6th of one class in 24 hours, is refused; accepted again at exactly 60 minutes or 24 hours, the later if both apply | 2c-fix |
| AC-26.10 | New: the same for joining waitlists | 2c-fix (3a was merged before) |
| FR-67, FR-68, RULE-11, "Roster" in the glossary | Part B: for a cancelled class, staff see the customers whose booking or place the class cancellation ended | 2c-fix (booked), 3c (waiting) |
| AC-31.5 | Part B, new: the booked customers of a cancelled class; not who had cancelled before; a customer is refused | 2c-fix |
| AC-32.4 | Part B, new: the same for the waiting customers | 3c |
| FR-53 | Part C: an unsent email that is no longer true is not sent; "Class cancelled" always is | 3b |
| NFR-28, ASSUMPTION-33 | Part C: skipped emails are deleted after 30 days too | 4b |

## CR-2, 2026-12-23 (awaiting approval; CR-1 before it)
Reasons and options: `docs/design/change-proposal-2.md`. Change request: `docs/client/changes/CR-2.md`.

| Id | Change | Built in |
|---|---|---|
| FR-09 | Sign-up takes no password; an Unconfirmed account never holds a password or a session | 2a |
| FR-11 | Only the address of an Active customer or of staff is refused; an Unconfirmed address signs up again, and its details and link are replaced | 2a |
| FR-12, RULE-19 | Setting a password through the link makes the account Active; opening the link changes nothing. From exactly 24 hours the link has expired | 2a |
| FR-12, 18+ field rule, ASSUMPTION-01, NFR-23 | Setting that password also confirms being 18 or older, agreeing to the terms and having read the privacy notice; the page says so, with both links, and that time is stored | 2a |
| FR-13 | A used sign-up link says that the account is ready and offers to sign in; only expired and replaced links offer a new one | 2a |
| FR-24 | An email change may take the address of an Unconfirmed account, which is removed when the change is confirmed | 4b |
| FR-73, FR-76, email address rule | A staff or first-admin invitation removes an Unconfirmed customer account with that address | 2a |
| FR-09, FR-11, FR-14 | They now name the limit of NFR-12 | 2a |
| FR-14, FR-20 | A new sign-up link also comes from signing up again and from a password reset request | 2a |
| FR-15 | Only Active customers and Active staff can sign in | 2a |
| FR-17 | A password set through a sign-up link also ends the 15-minute refusal | 2a |
| FR-21, FR-25 | Setting or changing a password cancels a pending email change | 4b |
| FR-22 | Now tested with US-16 instead of US-15 (the rule is the same) | 2a |
| FR-30 | Someone who hasn't finished signing up is asked to sign in and told how to get the link; there is no refusal for a signed-in Unconfirmed customer any more | 2a (sign-in page), 2b, 3a |
| FR-89, RULE-17, ASSUMPTION-20 | The 7 days count from the latest sign-up | 4b |
| NFR-12, ASSUMPTION-30 | Confirmation emails: 5 per address per hour, sign-ups included; the "+" variants of a mailbox share one further count of 5. A refused address takes no place, a failed request gives it back; the hour ends at exactly 60:00 | 2a |
| NFR-12, FR-24 | Emails that confirm a change of address have the same limits, counted apart from sign-ups | 4b |
| NFR-18 | The screen reader check is named as it is done: NVDA run by a tool, with its limits | as built |
| Permissions | "Confirm email / resend link" becomes two rows: choose the first password by link, ask for a new link with an old one | 2a |
| ASSUMPTION-03 | Name and email at sign-up; the password through the emailed link | 2a |
| ASSUMPTION-19 | Names confirmed customer accounts and staff accounts | 2a |
| AC-01.5, AC-03.8 | New: an unfinished customer sign-up blocks neither the first admin nor a staff invitation | 2a |
| AC-03.4, AC-34.3 | The account in the example is Active | 2a, 4b |
| AC-34.5 | New: a new password cancels a pending email change | 4b |
| AC-34.6 | New: an unfinished sign-up doesn't block an email change | 4b |
| AC-15.1, AC-15.3 | No password in the sign-up examples | 2a |
| AC-15.4 | Ana's account is Active | 2a |
| AC-15.6 | New: signing up again with an unconfirmed address, and what happens at the hourly limit (59:59 and 60:00) | 2a |
| AC-16.1 to AC-16.4 | A password is chosen through the link; the messages follow | 2a |
| AC-16.5 | New: a stranger's sign-up gives no access, also when a mail scanner opens the link | 2a |
| AC-16.6 | New: a password reset request sends a new sign-up link | 2a |
| AC-18.3, AC-26.7 | Asked to sign in, with the way to a new link; no booking or waitlist place | 2b, 3a |
| AC-39.4 | Eve "last signed up", because the 7 days count from the latest sign-up | 4b |
| AC-40.2 | While automatic deletion is off, the privacy notice says so; the 7 days count from the latest sign-up | as built; the 7 days in 2a |
| SCR-05, SCR-07 | SCR-05 is for a new email address only; sign-up links open SCR-07 | 2a, 4b |
| SCR-06, SCR-07 | SCR-06 tells everyone that it also sends a new sign-up link; SCR-07 shows the address the password is for, for a working link only | 2a |
| SCR-10 | "Visit" and "Booking rules" use its layout | as built |

## CR-1, 2026-12-23 (awaiting approval; A1 of 2026-12-21 before it)
Reasons and options: `docs/design/change-proposal-1.md`. Change request: `docs/client/changes/CR-1.md`.

| Id | Change | Built in |
|---|---|---|
| FR-17 | A password set through a valid emailed link ends the 15-minute refusal; asking for a link doesn't; letter case ignored | 1a-fix |
| FR-73 | A configured first-admin address that fails the field rules invites nobody and is logged without the address | 1a-fix |
| Email address rule | A stored address needs a domain with a dot and at least 2 characters after it, and only ASCII characters | 1a-fix (staff, first admin), 2a (sign-up), 4b (email change) |
| Permissions: Session × sign in | Allowed while signed in; it replaces the session | as built |
| AC-06.7 | New: refused until the link is used, then signed in at once | 1a-fix (staff); accepted in 2a with a customer |
| AC-02.3 | Applies unless a password was set through an emailed link since | 1a-fix |
| AC-04.3, RULE-20 | The message uses the full name | 1a-fix |
| AC-08.7 | Typographic apostrophe; the same for every quoted message | 1a-fix |
| AC-09.1 | The visible row has no year; the announced date has | as built |
| AC-15.3 | The incomplete address in the example is `eve@example` | 2a |
