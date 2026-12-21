# SCR-13 Class roster
**Pattern:** Detail with two sections, roster pattern (prototype: `prototype/office/roster.html`). **Route:** `/office/classes/:id`. **Roles:** teacher, admin. **Stories:** US-22 (AC-22.1, 22.2), US-23 (AC-23.1..23.3), US-24 (entry), US-31 (AC-31.1, 31.3), US-32 (AC-32.1, 32.2), US-33 (AC-33.1..33.8). Shell: G2. Customers get 403 (AC-22.3, 32.3, 33.6).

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
## Behaviour by time
Every header action and row action has a defined state at each time (A2 fix; AC-12.4, AC-23.2, AC-31.3, RULE-05, RULE-12). A control that is closed is either removed (row actions) or shown disabled with its reason as visible text, not a tooltip: header buttons use `aria-disabled="true"` (so they stay focusable and announce the reason through `aria-describedby`) and one reason line under the actions: "Closed because the class has started: it can't be edited, cancelled or booked into, and bookings can't be cancelled."

| Time | Edit class | Cancel class | Book for a customer | Row: Cancel booking | Row: Attendance |
|---|---|---|---|---|---|
| Before start | enabled (SCR-12, time fields locked if anyone is booked) | enabled | enabled (primary) | enabled | "Opens at 6:30 PM EST" (text, no controls) |
| Start to +7 days (RULE-12) | disabled + reason line; the form is read-only if reached by URL (AC-12.4) | disabled, reason "Started classes can't be cancelled" (AC-31.3) | disabled + reason line (no primary action on the page; the attendance marks are the task) | removed from the row (AC-23.2); the reason line explains it | controls enabled, each mark saves on change with `role="status"` "Ana Ruiz marked Attended." |
| After +7 days | disabled + reason line | disabled + reason line | disabled + reason line | removed | read-only with note "The 7-day window to change attendance ended on Tue 19 Jan, 6:30 PM EST." (AC-33.5) |
| Class cancelled | removed | removed | removed | removed | removed |

Sample "now" for all office prototypes: Tue 12 Jan 2027, 7:05 PM EST. The class list shows Wheel throwing basics under "Last 30 days" because it started at 6:30 PM; the roster prototype shows the "Start to +7 days" row.

| Early mark attempt | If reached by URL/API: "You can mark attendance from 6:30 PM EST" (AC-33.3) |
| Class cancelled | Chip "× Cancelled", lists show "Cancelled by the studio", actions removed |
| Past customer deleted | Row "Former customer" with attendance mark, no contact details (AC-37.2) |
## Actions
| Label | Role | Confirmation | Result |
|---|---|---|---|
| Book for a customer (primary) | teacher, admin | opens SCR-14 | |
| Edit class | both | | SCR-12 |
| Cancel booking (row, before start only) | both | Text depends on the live state (RULE-07, RULE-08). Waitlist exists and the promotion cut-off has not passed: "Cancel Ana Ruiz's booking for Wheel throwing basics? Ana will be emailed and the seat goes to the next person on the waitlist, Jo Mbeki." No waitlist: "Cancel Ana Ruiz's booking for Wheel throwing basics? Ana will be emailed and the seat becomes free to book." Past the cut-off (waitlist already closed): "Cancel Ana Ruiz's booking for Wheel throwing basics? Ana will be emailed. The waitlist has closed, so the seat becomes free to book and is not offered to anyone automatically." (AC-23.1) | row removed; "Ana Ruiz's booking was cancelled. Jo Mbeki moved up from the waitlist and was emailed." only when someone was promoted, otherwise "Ana Ruiz's booking was cancelled." |
| Cancel class | both | "Cancel Wheel throwing basics? 8 booked and 2 waiting people will be emailed." [Keep class] [Cancel class] (AC-31.1; counts from the live data) | status chip Cancelled; "Class cancelled. 10 people were emailed." |
| Attended / No-show | both | none | saves immediately; undo by choosing the other option |
## States
- **Loading:** summary skeleton + 5 table skeleton rows.
- **Empty:** booked: "No one has booked yet" (AC-22.2) with [Book for a customer]; waitlist: "Nobody is waiting" (AC-32.2); after start with no bookings: "Nobody was booked on this class" (AC-33.7).
- **Error:** page: "We couldn't load this class. Try again." Row action failure: banner "That didn't save. Ana Ruiz is still marked Not marked. Try again."
- **Populated:** as prototype.
## Responsive
Handset (< 860 px): both tables are replaced by card lists (prototype: no horizontal scroll at 390 px, WCAG 1.4.10). Booked card: name (with "Not marked" chip when unmarked), `mailto:`/`tel:` links, booked time, attendance segmented control full width (44 px targets). Before the class starts the card also has a "More" disclosure (`details`) holding "Cancel booking: <name>"; after start there is no row action, so no menu. Waitlist card: "1. Jo Mbeki", contact links, joined time. Summary becomes 2 columns; header actions stack full width with the reason line left-aligned below them.
## Accessibility
Each radio group labelled with the customer name; contact links are real links; table captions; attendance change announced; destructive buttons name the person; no information in colour alone (No-show chip text + glyph).
## Open issues
OI-9: Waitlist rows have no per-row action for staff (ASSUMPTION-26: staff do not remove waitlist entries). Confirmed as designed.
