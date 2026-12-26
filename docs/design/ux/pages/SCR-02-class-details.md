# SCR-02 Class details
**Pattern:** Detail, art-directed (prototype: `prototype/directions/*/class.html`). **Route:** `/classes/:id`. **Roles:** visitor, customer, teacher, admin. **Stories:** US-10 (AC-10.1..10.3), US-17 (AC-17.1), US-18 (AC-18.1..18.10), US-19 (AC-19.1..19.3), US-21, US-26 (AC-26.1..26.10), US-27 (AC-27.1). Shell: G1.

## Wireframe (desktop)
```
Schedule / Wheel throwing basics
Wheel throwing basics                         +----------------------------+
Lead paragraph.                               | WHEN  Tue 12 Jan 2027      |
WHAT YOU WILL MAKE ...                        |       6:30 PM-8:30 PM EST  |
GOOD TO KNOW (list)                           | SEATS oooooo... 3 left of 8|
YOUR TEACHER Mira Chen ...                    | PRICE $45, paid at studio  |
                                              | [Free to cancel] If you    |
                                              | book now ... until Mon 11  |
                                              | Jan 2027, 6:30 PM EST.     |
                                              | [ Book a seat ]            |
                                              +----------------------------+
```
Handset: the booking card follows the article; the jump link under the title says what is there and leads to it (see Responsive).

## Components
`app-page-header` (h1 = class title), booking card (`aside aria-labelledby`), seat indicator (G4), `app-status-chip`, notes (info/warn/error styles), `app-confirm-dialog` for cancelling and leaving (booking late asks in place), `app-empty-state` (not found), `app-error-state`.

## Card variants by viewer state (exactly one primary action)
| State | Card content | Primary action |
|---|---|---|
| Visitor, seats left | Facts + free-to-cancel note computed as if booking now | **Sign in to book** (returns here, AC-17.1); secondary text link "New here? Create an account". The same for someone who hasn't finished signing up: SCR-04 tells everyone how to (AC-18.3, AC-26.7) |
| Customer, seats left, before cancel-by | Facts + success note | **Book a seat** → success state below |
| Customer, seats left, after cancel-by (AC-18.4) | Warn note (G3) | **Book anyway**, then the question "Book {title} on Sat 16 Jan, 10:00 AM EST?" with "Yes, book this seat" and "Go back". The question's group takes the focus, and its accessible name is the late warning followed by the question |
| Customer, own booking not read yet | "Checking your booking…" (for screen readers; a skeleton for the eye) | none |
| Customer, own booking can't be read | Error note "We couldn't check whether you've already booked this class." | none filled; outline **Try again** |
| Customer, already booked | Chip "• Booked", "Cancel online until {…}" or "Too late..." (G3) | None filled; outline **Cancel booking** (danger) opens SCR-08's question. While it is unknown whether a cancellation went through, the chip says "Not checked". Primary = none; page then has no filled button, which is allowed because the booking exists |
| Customer, full, waitlist open (the server's `waitlistOpen`, never the device's clock) | Note: "**If a seat comes free, we book it for you.** We don't ask first; we email you. Seats go in the order people joined." "You'll see your number as soon as you join." "Changed your mind? Leave the waitlist any time before then. Once you have a seat, cancel online until {cancel-by}. If you get it after that, until {cut-off}." (after the cancel-by time only "... cancel online until {cut-off}.") "The waitlist closes {…}." | **Join the waitlist** |
| Visitor, full, waitlist open | The same note | **Sign in to join the waitlist**; "New here? Create an account" |
| Customer, on the waitlist | Chip "You're number 2 on the waitlist" (AC-27.1; 3a leaves out "You're", put right in 2c-fix) + "If a seat comes free, we book it for you and email you." "Can't come any more? Leave the waitlist." "The waitlist closes {…}." | outline **Leave the waitlist** (asks in SCR-08's dialog) |
| Customer, on the waitlist, waitlist closed | "The waitlist has closed and you didn't get a seat from it." Then "If a seat comes free, you can still book it here.", or, with a free seat, "One is free now, and anyone can book it." | none, or **Book a seat** |
| Customer or visitor, full, waitlist closed | Note "The waitlist for this class has closed. If a seat comes free, you can still book it here." | none; link "See other classes" |
| Customer, seat from the waitlist | As "already booked", with "You have a seat from the waitlist." | as "already booked" |
| Class Cancelled (FR-04) | Chip "× Cancelled", "This class has been cancelled."; on a handset shown under the title | none; link "See other classes" |
| Class started | "This class has already started."; on a handset shown under the title | none; link "See other classes" |
| Teacher or admin | Facts + link "Open roster" (to SCR-13) | none (cannot book) |

## Data
Title, description, what you will make, what to bring, access info, teacher name and one-sentence bio, start–end with zone, seats left of capacity, price (omitted if none, AC-10.2), cancel-by preview (server-computed).
"Good to know" holds only sentences that are true of every class: "Wear clothes you do not mind getting clay on. We provide aprons.", "The studio is step-free from the street, and the accessible washroom is on the same floor.", "Arrive five minutes early." The prototype's "No experience needed." and "Short nails help." are left out. The studio owner still approves the sentences (open-issues OI-D5).

## Actions and results
Before a booking is sent, the page reads again who is signed in and the class itself. While it works the button says "Booking…"; after half a second screen readers hear "Booking your seat…". A duplicate press is ignored (AC-18.7). The outcome stands first in the card, with a heading; the focus goes to the card, or stays on the button after a failure.

| Outcome | Heading | Text |
|---|---|---|
| Booked (AC-18.1; `role="status"`) | "Your seat is confirmed" | "{title}, Sat 16 Jan, 10:00 AM EST. Pay $45 at the studio. We've emailed the details to ana@example.com." (no price sentence without a price), "Cancel online until {…}" (G3), link "See my bookings"; the seat text updates |
| No answer at first, booking found (`role="status"`) | "Your seat is booked" | Class, time and price as above, "No answer came back at first, so we checked.", "Cancel online until {…}" |
| Already booked (AC-18.2; `role="status"`) | none | "You're already booked for this class." |
| Filled up meanwhile (AC-19.1, 19.2; this row and all below `role="alert"`) | "Class full" | "This class has just filled up. You haven't been booked." plus [Join the waitlist] before the cut-off (AC-19.3: none after) |
| Started (AC-18.5) or cancelled (AC-18.6) meanwhile | "Not booked" | "This class has already started." or "This class has been cancelled.", then "You haven't been booked." |
| Busy (503) | "Not booked" | "The booking system is busy, so your seat wasn't booked. Try again in a moment." |
| Too many bookings (429, ADR-007 point 5) | "Not booked" | "You've booked very often in a short time, so your seat wasn't booked. Try again in {n} minutes, or call (212) 555-0147." Over an hour: "in about {n} hours". The wait comes from `Retry-After`, 15 minutes if there is none |
| Refused or failed, and nothing was booked | "Not booked" | "Something went wrong, so your seat wasn't booked." "Try again, or call (212) 555-0147." |
| No answer, and no booking found | "We're not sure yet" | "We lost the connection while booking." (server error: "Something went wrong while booking.") "We can't see a booking for you yet." "Try again: we'll check first, so you can't be booked twice." |
| No answer, and the check failed too | "We're not sure yet" | As above, with "We can't check your bookings right now." and "Check your email before you rely on it, or try again: we'll check first, so you can't be booked twice. You can also call (212) 555-0147." |
| **The class has changed:** title, time or price is no longer what the page showed; nothing is sent, and a second press books | "This class has changed" | "It's now {title}, Sat 16 Jan, 10:00 AM-12:00 PM EST." "The price is $45." "You haven't been booked. If this still suits you, book below." While an earlier try is unsettled: "We can't see a booking for you yet." instead of "You haven't been booked." |
| **Another account is signed in:** seen by the page, or refused by the server (409 `different-account`, ADR-009) | "A different account is signed in" | After a press that was refused or not sent: "You haven't been booked." Then "You're now signed in as {name}." and, only if that account can book here, "If you book now, the seat will be for {name}." While an earlier try is unsettled, instead of "You haven't been booked.": "We couldn't confirm whether the earlier try booked a seat for the other account. Check that account's email or call (212) 555-0147." |
| **Signed out elsewhere** before the answer to a booking came | "You've been signed out" | "We couldn't confirm whether your seat was booked. Check your email, or sign in and open this class again." |

**Who is signed in is asked again after a 409 `different-account` and after every read-back of a booking:**

| Who is signed in now | After the 409: this press booked nothing | After a read-back: what was read isn't trusted yet |
|---|---|---|
| Someone else | The row "Another account is signed in" | The same row, as unsettled; what was read is dropped |
| Nobody | The signed-out page, which leads back to this class; while an earlier try is unsettled, the row "Signed out elsewhere" | The row "Signed out elsewhere"; what was read is dropped |
| The same person (back again) | "Not booked": "Something went wrong, so your seat wasn't booked."; a new press sends again | What was read counts |
| Can't be read | As the same person; nobody is named | "We're not sure yet", with "We can't check your bookings right now."; what was read is dropped |

While an earlier try is unsettled, "Not booked" in this table becomes the matching "We're not sure yet" row.

After a failure the button says "Try again".
**Cancelling** ends with SCR-08's headings and texts, in the card: "Booking cancelled" as `role="status"`, refusals and failures as `role="alert"`. Cancelling, joining and leaving on this page treat another account the same way, with "Nothing was cancelled." or "Nothing was changed." in place of the sentence about booking.
**Joining:** success "You're number 1 on the waitlist" (AC-26.1), with class and time, what happens with a free seat and when the waitlist closes. If the answer was lost at first: "That took longer than usual, but you're on the list." Good news instead: a seat is free, "A seat has just come free": "You weren't added to the waitlist. Book the seat now if you want it." + [Book a seat] (AC-26.3); already on it "You're already on the waitlist for this class." with the number (AC-26.6). Refused, heading "Not on the waitlist": closed "The waitlist for this class has closed." (AC-26.5), started or cancelled as for booking; busy "The booking system is busy, so you weren't added. Try again in a moment."; failed "Something went wrong, so you weren't added." Lost: "We're not sure yet", "We can't see you on the waitlist yet." "Try again: we'll check first, so you aren't added twice." The class changed: as for booking, with "You haven't joined the waitlist." Joined too often (429, ADR-007 point 5) "You've joined waitlists very often in a short time, so you're not on this one. Try again in {n} minutes, or call (212) 555-0147.", with the wait as in "Too many bookings".
**Leaving:** SCR-08's question, headings and texts, in the card, without the link back to this page. Positions of others update on their next view.

## States
- **Loading:** skeleton for title, 3 paragraphs and the card (fixed height).
- **Empty / not found (AC-10.3):** page "Class not found. That class may have been removed, or the link is wrong." [See the schedule]. HTTP 404 semantics, title "Class not found | Fig Street Pottery". Also used for ids of other people's records where relevant (FR-35).
- **Page failed to load:** heading "We couldn't load this class", "Check your connection and try again. Or call the studio on (212) 555-0147." [Try again]. It says nothing about a booking.
- **Error (booking failed):** see "Actions and results". **Error (cancelling failed):** SCR-08. **Error (joining or leaving failed):** see "Joining" and "Leaving"; the page says that nothing was changed only when that is known.
- **Populated:** above.

## Responsive
Desktop two columns (article | sticky card 380 px). Below 860: single column in DOM order (title, then content, then the booking card), so reading order equals visual order (WCAG 1.3.2; A2 fix, the card is no longer reordered above the `h1`). A "Book a seat: 3 left, $45" jump link under the `h1` reaches the card, and the card heading names the class ("Book Wheel throwing basics, Tue 12 Jan"). Sticky card disabled on handset (no obscured focus, WCAG 2.4.11).

## Accessibility
Focus order: nav, breadcrumb, h1, article, booking card. The card comes **after** the article in the DOM at every width, so reading order equals visual order; on a handset the jump link under the `h1` reaches it. Action outcomes announced in a single `role="status"` region; errors `role="alert"`. Buttons name the class for screen readers only where several exist on the page (not here). The disabled-looking states are text, not disabled buttons, where an action does not exist. 24 px minimum target (2.5.8) met (44 px).

## Open issues
OI-2: Teacher bio and "What you will make" are extra class fields the data model may not have (06-screens lists description only). Default: all in `description` as simple paragraphs; "Good to know" is a studio-wide block (C-07/C-08), not per class.
