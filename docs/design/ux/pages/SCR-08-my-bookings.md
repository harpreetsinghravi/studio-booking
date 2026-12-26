# SCR-08 My bookings
**Pattern:** List, art-directed (prototype: `prototype/directions/*/my-bookings.html`). **Route:** `/my/bookings`. **Roles:** customer. **Stories:** US-20 (AC-20.1..20.5), US-21 (AC-21.1..21.5), US-27 (AC-27.1), US-28 (AC-28.1, 28.3..28.5), US-29 (AC-29.3). Shell: G1. Visitors are sent to sign-in (AC-17.3); another person's booking id answers "Not found" (AC-20.4).

## Wireframe
```
My bookings
COMING UP
12 TUE  Wheel throwing basics   6:30 PM-8:30 PM EST / with Mira Chen
        [. Booked] Too late to cancel online. To cancel, call the studio on (212) 555-0147.   (no button)
16 SAT  Pinch pots              [o Waitlist position 2] Closes Sat 16 Jan, 8:00 AM EST ...  [Leave waitlist]
21 THU  Glazing workshop        [. Booked] Cancel online until Wed 20 Jan 2027, 7:00 PM EST  [Cancel booking]
PAST AND CANCELLED (newest first)
5 Jan  Wheel throwing basics   Attended
2 Jan  Coil-built vessels      Cancelled by you
```
## Components
`app-page-header` (h1, no primary action: the page's job is review; the only filled button anywhere is none; "See the schedule" is a link), booking row (date, title link, meta, `app-status-chip`, time-rule text, one action), `app-confirm-dialog`, `app-empty-state`, `app-error-state`, buttons "Show more" (coming up) and "Show older" (past), server-paged, 20 per page; if that fails: "We couldn't load more bookings. Check your connection and try again."
## Row content
Upcoming in start order: Booked / "Waitlist position n" (AC-20.1; 3a says "Number n on the waitlist", put right in 2c-fix) / a seat from the waitlist (Booked, with "You have a seat from the waitlist." and its own cancel-by time). A waiting place says "If a seat comes free before the waitlist closes, we book it for you and email you." "Can't come any more? Leave the waitlist." "The waitlist closes {…}. After that, anyone can book a free seat on the class page." The time is `classInfo.promotionCutoff`; the page never works it out (from 2c-fix). If the server says that the waitlist has closed (`waitlistOpen` false, until the place moves to the past list): "The waitlist has closed. If a seat is free, anyone can book it on the class page.", without [Leave waitlist] (from 2c-fix). Past and cancelled newest first with status text: Attended, No-show, Cancelled by you, Cancelled by the studio, Class cancelled, "Waitlist closed, no seat" (AC-29.3), Left the waitlist; without an attendance mark "Past class" (the server says when; the device's clock isn't asked). Someone who booked a free seat after the waitlist closed has both: the booking under "Coming up" and "Waitlist closed, no seat" here (AC-29.3, AC-29.4). Past rows show the year ("2026, 10:00 AM-12:00 PM EST"). The title of a booking cancelled by the customer or by staff links to the class while that is scheduled and ahead; other past titles are plain text. No price: it isn't in the data of this page. Time-rule copy from `_shared.md` G3.
## Actions
| Label | Role | Confirmation | Result |
|---|---|---|---|
| Cancel booking | customer (own) | dialog "Cancel your booking for Wheel throwing basics on Tue 12 Jan? Your seat goes to the first person on the waitlist. If nobody is waiting, others can book it. You may not get it back." [Keep my seat] (filled, default focus; G7 for a window that is too small) [Cancel booking] (red outline) | Row moves to past as "Cancelled by you"; outcomes below; AC-21.1/21.2 (at the exact cancel-by second still allowed). Meanwhile the button says "Cancelling…" and the other cancel buttons are disabled |
| Cancel booking (after cancel-by) | customer | none: the button is replaced by the sentence "Too late to cancel online. To cancel, call the studio on (212) 555-0147." with a `tel:` link (a disabled button that looks enabled was an A2 finding); the status chip stays the single "Booked" chip (green, same as any booked row); if the server refuses (clock skew) banner "Too late to cancel online. Please contact the studio." + phone, booking unchanged (AC-21.3, FR-38) | |
| Leave waitlist | customer | dialog "Leave the waitlist for Pinch pots on Sat 16 Jan? You're number 2. If you join again, you go to the end of the list." [Keep my place] (filled, default focus) [Leave waitlist] (red outline) | Row moves to past "Left the waitlist" (AC-27.1); outcomes below |
**How "Cancel booking" can end** (SCR-02 uses the same question and texts). "{booking}" is "Pinch pots on Sat 16 Jan".

| Outcome | Heading | Text |
|---|---|---|
| Cancelled | "Booking cancelled" | "Your booking for {booking} is cancelled." If the answer was lost at first: "No answer came back at first, so we checked." While the class is ahead: "Changed your mind? See Pinch pots to book again while seats are left." (not on SCR-02) |
| Cancelled before | "Already cancelled" | "You had already cancelled your booking for {booking}." (with "Changed your mind? ..."), "The studio had already cancelled your booking for {booking}." or, when it isn't known who, "Your booking for {booking} has already been cancelled." |
| The class was cancelled | "Class cancelled" | "{booking} has been cancelled, so there is nothing for you to cancel." |
| The booking can't be found | "Booking not found" | "We can't find your booking for {booking} any more." |
| The class has started | "Not cancelled" | "{booking} has already started. Your booking was not cancelled." |
| Too late (AC-21.3) | "Not cancelled" | "Too late to cancel online. Please contact the studio." "Your booking for {booking} has not been cancelled." "Studio phone: (212) 555-0147" |
| The class changed; nothing is sent | "This class has changed" | "It's now {title}, {day, time}. Nothing was cancelled." "If you still want to cancel, press Cancel booking." |
| Failed, or busy | "Not cancelled" | "Something went wrong, so your booking for {booking} was not cancelled. Try again, or call (212) 555-0147.", or "The booking system is busy, so your booking for {booking} was not cancelled. Try again in a moment." |
| No answer, still booked | "We're not sure yet" | "We lost the connection while cancelling." (server error: "Something went wrong while cancelling.") "Your booking for {booking} still shows as booked. Try again: we'll check first, so nothing is done twice." |
| No answer, and it can't be checked | "We're not sure yet" | "We couldn't confirm whether your booking for {booking} was cancelled. Try again: we'll check first. Or call (212) 555-0147." The booking's chip says "Not checked" |
| Another account is signed in | "A different account is signed in" | "You're now signed in as {name}." and "Nothing was cancelled."; if something was sent before: "We couldn't confirm whether the other account's booking was cancelled. Check that account's email. Or call (212) 555-0147." |
| Signed out | "You've been signed out" (SCR-02; this page goes to the signed-out page) | "We couldn't confirm whether your booking was cancelled. Check your email, or sign in and open My bookings." |

**How "Leave waitlist" can end** (SCR-02 uses the same texts, and its button's name "Leave the waitlist"). The button is named only while it is there.

| Outcome | Heading | Text |
|---|---|---|
| Left | "You left the waitlist" | "You left the waitlist for Pinch pots." While the class is ahead: "Changed your mind? See Pinch pots to join again, at the end of the list, while the waitlist is open." |
| Left before, ended, or not found | "Already off the waitlist", "No longer on the waitlist", "Waitlist place not found" | "You had already left the waitlist for {booking}.", "Your place on the waitlist for {booking} had already ended.", "We can't find your place on the waitlist for {booking} any more." |
| A seat came first | "You have a seat" | "A seat came free before you left the waitlist, so you're booked for {booking}." "If you don't want it, cancel the booking." |
| The number or the class changed; nothing is sent | "You've moved up" or "This class has changed" | "You're now number 1 for {booking}, and still on the waitlist." or "It's now {title}, {day, time}. You're still on the waitlist." Then "If you still want to leave, press Leave waitlist again." |
| Failed, or busy | "Still on the waitlist" | "We couldn't take you off the waitlist just now." "You're still number 2." "Try again in a moment, or call (212) 555-0147." |
| No answer | "We're not sure yet" | "You still show as number 2 on the waitlist for {booking}." or "We couldn't confirm whether you left the waitlist for {booking}.", then "Try again: we'll check first." |
| Another account, or signed out | As for cancelling | "You're now signed in as {name}." "Nothing was changed." or "We couldn't confirm whether the other account left the waitlist."; "We couldn't confirm whether you left the waitlist." "Sign in and open My bookings to check." |

Here the outcome is a box above the lists, or in the row while the booking is still coming up. It takes the focus; if the person has moved on meanwhile, it is announced instead.

## States
- **Loading:** 3 skeleton rows.
- **Empty (AC-20.3):** "You have no bookings yet." + [See the schedule] link-button (outline). If only past items exist: Coming up shows "Nothing booked. See the schedule." and the past list is shown. The same stands after a cancellation that leaves nothing, instead of "You have no bookings yet."
- **Error:** "We couldn't load your bookings. Try again." + phone; per-action error: banner above the row with what did not change. Another account signed in meanwhile (409 `different-account`, ADR-009): "A different account is signed in. You're now signed in as {name}. Nothing was cancelled." (leaving a waitlist: "Nothing was changed."), an open dialog closes, and the list is read again for that person. The list sends the id of the account it was loaded for.
- **Populated:** as above.
## Responsive
Handset: date numeral 72 px left, actions stack under text, full-width 44 px. 
## Accessibility
List `<ol>` per section with `h2`; each action's accessible name includes class and date; dialogs per G7; the outcome is a named box that takes the focus, so it is said once; after the cancel-by time there is no cancel control, only the reason text and the phone link; times carry zone abbreviations (ASSUMPTION-15).
## Open issues
OI-4 DST: show the cancel-by "as stored" (EST/EDT as at that moment, AC-20.5 "Sat 13 Mar 2027, 9:00 AM EST") with no extra explanation here; the explanation lives in the booking rules page.
