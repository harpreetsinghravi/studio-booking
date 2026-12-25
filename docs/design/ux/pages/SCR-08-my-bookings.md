# SCR-08 My bookings
**Pattern:** List, art-directed (prototype: `prototype/directions/*/my-bookings.html`). **Route:** `/my/bookings`. **Roles:** customer. **Stories:** US-20 (AC-20.1..20.5), US-21 (AC-21.1..21.5), US-27 (AC-27.1), US-28 (AC-28.1, 28.3..28.5), US-29 (AC-29.3). Shell: G1. Visitors are sent to sign-in (AC-17.3); another person's booking id answers "Not found" (AC-20.4).

## Wireframe
```
My bookings
[Seat confirmed] You now have a seat in Glazing workshop ... (only right after booking)
COMING UP
12 TUE  Wheel throwing basics   6:30 PM-8:30 PM EST . Mira Chen . $45, paid at the studio
        [. Booked] Too late to cancel online. To cancel, call the studio on (212) 555-0147.   (no button)
16 SAT  Pinch pots              [o Waitlist position 2] Closes Sat 16 Jan, 8:00 AM EST ...  [Leave waitlist]
21 THU  Glazing workshop        [. Booked] Cancel online until Wed 20 Jan 2027, 7:00 PM EST  [Cancel booking]
PAST AND CANCELLED (newest first)
5 Jan  Wheel throwing basics   Attended
2 Jan  Coil-built vessels      Cancelled by you
```
## Components
`app-page-header` (h1, no primary action: the page's job is review; the only filled button anywhere is none; "See the schedule" is a link), booking row (date, title link, meta, `app-status-chip`, time-rule text, one action), `app-confirm-dialog`, `app-empty-state`, `app-error-state`, "Show older" button (server-paged, 20 per page).
## Row content
Upcoming in start order: Booked / Waitlist position n / promoted ("You have a seat. Cancel online until …"). Past and cancelled newest first with status text: Attended, No-show, Cancelled by you, Cancelled by the studio, Class cancelled, "Waitlist closed, no seat" (AC-29.3), Left the waitlist. Time-rule copy from `_shared.md` G3.
## Actions
| Label | Role | Confirmation | Result |
|---|---|---|---|
| Cancel booking | customer (own) | dialog "Cancel your booking for Wheel throwing basics on Tue 12 Jan? Your seat will go to someone else." [Keep my seat] (default focus) [Cancel booking] | Row moves to past as "Cancelled by you"; status announce "Booking cancelled. 1 seat is free again."; AC-21.1/21.2 (at the exact cancel-by second still allowed) |
| Cancel booking (after cancel-by) | customer | none: the button is replaced by the sentence "Too late to cancel online. To cancel, call the studio on (212) 555-0147." with a `tel:` link (a disabled button that looks enabled was an A2 finding); the status chip stays the single "Booked" chip (green, same as any booked row); if the server refuses (clock skew) banner "Too late to cancel online. Please contact the studio." + phone, booking unchanged (AC-21.3, FR-38) | |
| Leave waitlist | customer | dialog "Leave the waitlist for Pinch pots? You're number 2." | Row moves to past "Left the waitlist" (AC-27.1) |
## States
- **Loading:** 3 skeleton rows.
- **Empty (AC-20.3):** "You have no bookings yet." + [See the schedule] link-button (outline). If only past items exist: Coming up shows "Nothing booked. See the schedule." and the past list is shown.
- **Error:** "We couldn't load your bookings. Try again." + phone; per-action error: banner above the row with what did not change. Another account signed in meanwhile (409 `different-account`, ADR-009): "A different account is signed in. You're now signed in as {name}. Nothing was cancelled." (leaving a waitlist: "Nothing was changed."), an open dialog closes, and the list is read again for that person. The list sends the id of the account it was loaded for.
- **Populated:** as above.
## Responsive
Handset: date numeral 72 px left, actions stack under text, full-width 44 px. 
## Accessibility
List `<ol>` per section with `h2`; each action's accessible name includes class and date; dialogs per G7; outcome announced by `role="status"`; after the cancel-by time there is no cancel control, only the reason text and the phone link; times carry zone abbreviations (ASSUMPTION-15).
## Open issues
OI-4 DST: show the cancel-by "as stored" (EST/EDT as at that moment, AC-20.5 "Sat 13 Mar 2027, 9:00 AM EST") with no extra explanation here; the explanation lives in the booking rules page.
