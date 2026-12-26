# SCR-13 Class roster
**Pattern:** Detail with two sections, roster pattern (prototype: `prototype/office/roster.html`). **Route:** `/office/classes/:id`. **Roles:** teacher, admin. **Stories:** US-22 (AC-22.1, 22.2), US-23 (AC-23.1..23.3), US-24 (entry), US-31 (AC-31.1, 31.3, 31.5), US-32 (AC-32.1, 32.2, 32.4), US-33 (AC-33.1..33.8). Shell: G2. Customers get 403 (AC-22.3, 32.3, 33.6).

## Wireframe
```
Classes / Wheel throwing basics
Wheel throwing basics [● Full]            [Edit class] [Cancel class] [ Book for a customer ]
Tue 12 Jan 2027, 6:30 PM-8:30 PM EST. Attendance opens at the start and stays open until Tue 19 Jan, 6:30 PM EST.
                      (after start: all three disabled + "Closed because the class has started: ...")
Teacher Mira Chen | Booked 8 / 8 | Waiting 2 | Price $45, paid at the studio
BOOKED (8)    all rows, no paging (a class holds at most 30)
Customer | Email | Phone | Booked | Attendance [Attended|No-show]   (+ Cancel booking before start only)
WAITLIST (2)   Position | Customer | Email | Phone | Joined
```
## Components
`app-page-header` (title, status chip, actions; primary = "Book for a customer"), `app-detail-list` summary, two `app-data-table`s (booked: at most 30 rows, so it loads all rows with no pager; waitlist, same), segmented radio group for attendance (`role="radiogroup"` with visually hidden radios), `app-confirm-dialog`, `app-empty-state`, SCR-14 dialog.
Booked customers stand in order of name, whatever their capitals and accents, with former customers last. The page doesn't say so. A customer without a phone: "No phone number" (in the table a dash, read out as that). The summary says "Seats: 2 / 6 booked" where the wireframe has "Booked". On a cancelled class "Seats" and "Waiting" are left out: both counts are 0 by then and would contradict the lists below (from 2c-fix).
## Behaviour by time
Every header action and row action has a defined state at each time (A2 fix; AC-12.4, AC-23.2, AC-31.3, RULE-05, RULE-12). A control that is closed is either removed (row actions) or shown disabled with its reason as visible text, not a tooltip: header buttons use `aria-disabled="true"` (so they stay focusable and announce the reason through `aria-describedby`) and one reason line under the actions: "Closed because the class has started: it can't be edited, cancelled or booked into, and bookings can't be cancelled." Until booking for a customer exists (3c), it says "it can't be edited or cancelled, and bookings can't be cancelled."

| Time | Edit class | Cancel class | Book for a customer | Row: Cancel booking | Row: Attendance |
|---|---|---|---|---|---|
| Before start | enabled (SCR-12, time fields locked if anyone is booked) | enabled | enabled (primary) | enabled | "Opens at 6:30 PM EST" (text, no controls) |
| Start to +7 days (RULE-12) | disabled + reason line; the form is read-only if reached by URL (AC-12.4) | disabled, reason "Started classes can't be cancelled" (AC-31.3) | disabled + reason line (no primary action on the page; the attendance marks are the task) | removed from the row (AC-23.2); the reason line explains it | controls enabled, each mark saves on change with `role="status"` "Ana Ruiz marked Attended." |
| After +7 days | disabled + reason line | disabled + reason line | disabled + reason line | removed | read-only with note "The 7-day window to change attendance ended on Tue 19 Jan, 6:30 PM EST." (AC-33.5) |
| Class cancelled | removed | removed | removed | removed | removed |

Sample "now" for all office prototypes: Tue 12 Jan 2027, 7:05 PM EST. The class list shows Wheel throwing basics under "Last 30 days" because it started at 6:30 PM; the roster prototype shows the "Start to +7 days" row.

| Early mark attempt | If reached by URL/API: "You can mark attendance from 6:30 PM EST" (AC-33.3) |
| Class cancelled | Chip "× Cancelled", actions removed. The heading is "Booked when the class was cancelled (8)" and the list shows those people with email and phone, so that staff can call somebody whose email didn't arrive (from 2c-fix). The same for "Waiting when the class was cancelled (2)" (from 3c). People who had cancelled or left before aren't shown. No attendance column |
| Past customer deleted | Row "Former customer" with attendance mark, no contact details (AC-37.2) |
## Actions
| Label | Role | Confirmation | Result |
|---|---|---|---|
| Book for a customer (primary) | teacher, admin | opens SCR-14 | |
| Edit class | both | | SCR-12 |
| Cancel booking (row, before start only) | both | "Cancel Ana Ruiz's booking for Wheel throwing basics?" Nobody waiting: "Ana will be emailed and the seat becomes free to book." Somebody waiting: "Ana will be emailed and the seat goes to the next person on the waitlist. If the waitlist has closed (Tue 12 Jan, 4:30 PM EST), the seat becomes free to book instead." (AC-23.1; the time is `classInfo.promotionCutoff` from 2c-fix) | row removed; "Ana Ruiz's booking was cancelled." Who moved up isn't said, because the answer doesn't tell |
| Buttons of that question | both | [Keep booking] (default focus) [Cancel booking] | While one cancel is under way its button says "Cancelling…" and all the others are disabled |
| Cancel class | both | "Cancel Wheel throwing basics?" "The class is on Tue 12 Jan, 6:30 PM EST." "8 booked and 2 waiting people will be emailed." "They lose their seats and waitlist places. This can't be undone." [Keep class] (filled, default focus) [Cancel class] (red outline) (AC-31.1). One kind only: "2 booked people will be emailed."; none: "Nobody is booked or waiting, so nobody will be emailed." The counts are read again before sending; if they differ, it asks again: "The numbers changed. Before: 8 booked, 3 waiting." | status chip Cancelled; heading "Class cancelled", "Wheel throwing basics is cancelled. 10 people were emailed." Lost answer: "We're not sure yet" and "Try again: we'll check first, so nobody is emailed twice."; read back as cancelled: "Anyone who was booked or waiting is emailed." |
| Attended / No-show | both | none | saves immediately; undo by choosing the other option |
**How "Cancel booking" can end** (a box above the list that takes the focus; announced instead if the person has moved on):

| Outcome | Heading | Text |
|---|---|---|
| Cancelled | "Booking cancelled" | As in the table above; if the answer was lost at first, "No answer came back at first, so we checked." |
| Cancelled before by someone else | "Already cancelled" | "Ana Ruiz's booking had already been cancelled." |
| The class started meanwhile (AC-23.2) | "Not cancelled" | "The class has started, so Ana Ruiz's booking was not cancelled." |
| The class changed meanwhile; nothing is sent | "This class has changed" | "Nothing was cancelled. Check the class above, then try again." |
| Failed, or busy | "That didn't save" | "Ana Ruiz is still booked. Try again.", or "The booking system is busy. Ana Ruiz is still booked. Try again in a moment." |
| No answer | "We're not sure yet" | "We lost the connection while cancelling." (server error: "Something went wrong while cancelling.") "Ana Ruiz still shows as booked. Try again: we'll check first, so nothing is done twice." If it can't be checked: "We couldn't confirm whether Ana Ruiz's booking was cancelled." |
| Another member of staff is signed in | "A different account is signed in" | "You're now signed in as {name}. Nothing was cancelled." If something was sent: "We couldn't confirm whether Ana Ruiz's booking was cancelled. Check the list below." |

## States
- **Not found:** "We can't find that class. The link may be old or mistyped." [Back to classes].
- **Loading:** summary skeleton + 5 table skeleton rows.
- **Empty:** booked: "No one has booked yet" (AC-22.2) with [Book for a customer]; waitlist: "Nobody is waiting" (AC-32.2); after start with no bookings: "Nobody was booked on this class" (AC-33.7); class cancelled: "This class has been cancelled. Nobody was booked on it."
- **Error:** page: "We couldn't load this class. Try again." Row action failure: banner "That didn't save. Ana Ruiz is still marked Not marked. Try again."
- **Populated:** as prototype.
## Responsive
Below 68.75em (1100 px at normal text size, sooner with larger text; at 1024 the table cut a button): both tables are replaced by card lists (prototype: no horizontal scroll at 390 px, WCAG 1.4.10). Booked card: name (with "Not marked" chip when unmarked), `mailto:`/`tel:` links, booked time, attendance segmented control full width (44 px targets). Before the class starts the card also has a "More" disclosure (`details`) holding "Cancel booking: <name>"; after start there is no row action, so no menu. Waitlist card: "1. Jo Mbeki", contact links, joined time. Summary becomes 2 columns; header actions stack full width with the reason line left-aligned below them.
## Accessibility
Each radio group labelled with the customer name; contact links are real links; table captions; attendance change announced; destructive buttons name the person; no information in colour alone (No-show chip text + glyph).
## Open issues
OI-9: Waitlist rows have no per-row action for staff (ASSUMPTION-26: staff do not remove waitlist entries). Confirmed as designed.
