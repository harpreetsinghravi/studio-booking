# SCR-13 Class roster
**Pattern:** Detail with two sections, roster pattern (prototype: `prototype/office/roster.html`). **Route:** `/office/classes/:id`. **Roles:** teacher, admin. **Stories:** US-22 (AC-22.1, 22.2), US-23 (AC-23.1..23.3), US-24 (entry), US-31 (AC-31.1, 31.3), US-32 (AC-32.1, 32.2), US-33 (AC-33.1..33.8). Shell: G2. Customers get 403 (AC-22.3, 32.3, 33.6).

## Wireframe
```
Classes / Wheel throwing basics
Wheel throwing basics [● Full]            [Edit class] [Cancel class] [ Book for a customer ]
Tue 12 Jan 2027, 6:30 PM-8:30 PM EST. Attendance opens at the start and stays open until Tue 19 Jan, 6:30 PM EST.
Teacher Mira Chen | Booked 8 / 8 | Waiting 2 | Price $45, paid at the studio
BOOKED (8)
Customer | Email | Phone | Booked | Attendance [Attended|No-show] | Cancel booking
WAITLIST (2)   Position | Customer | Email | Phone | Joined
```
## Components
`app-page-header` (title, status chip, actions; primary = "Book for a customer"), `app-detail-list` summary, two `app-data-table`s (booked: ≤ 30 rows so no paging needed but built with the server contract; waitlist), segmented radio group for attendance (`role="radiogroup"` with visually hidden radios), `app-confirm-dialog`, `app-empty-state`, SCR-14 dialog.
## Behaviour by time
| Time | Page behaviour |
|---|---|
| Before start | Attendance column shows "Opens at 6:30 PM EST" (text, no controls); cancel booking and book for customer enabled; Cancel class enabled |
| Start to +7 days (RULE-12) | Attendance controls enabled, each mark saves on change with `role="status"` "Ana Ruiz marked Attended."; Cancel class disabled with reason "Started classes can't be cancelled" (AC-31.3); Cancel booking disabled after start (AC-23.2) |
| After +7 days | Marks read-only with note "The 7-day window to change attendance ended on Tue 19 Jan, 6:30 PM EST." (AC-33.5) |
| Early mark attempt | If reached by URL/API: "You can mark attendance from 6:30 PM EST" (AC-33.3) |
| Class cancelled | Chip "× Cancelled", lists show "Cancelled by the studio", actions removed |
| Past customer deleted | Row "Former customer" with attendance mark, no contact details (AC-37.2) |
## Actions
| Label | Role | Confirmation | Result |
|---|---|---|---|
| Book for a customer (primary) | teacher, admin | opens SCR-14 | |
| Edit class | both | | SCR-12 |
| Cancel booking (row) | both | "Cancel Ana Ruiz's booking for Wheel throwing basics? Ana will be emailed and the seat goes to the next person on the waitlist." (AC-23.1) | row removed; "Ana Ruiz's booking was cancelled. Jo Mbeki moved up from the waitlist and was emailed." when promoted |
| Cancel class | both | "Cancel Wheel throwing basics? 8 booked and 2 waiting people will be emailed." [Keep class] [Cancel class] (AC-31.1; counts from the live data) | status chip Cancelled; "Class cancelled. 10 people were emailed." |
| Attended / No-show | both | none | saves immediately; undo by choosing the other option |
## States
- **Loading:** summary skeleton + 5 table skeleton rows.
- **Empty:** booked: "No one has booked yet" (AC-22.2) with [Book for a customer]; waitlist: "Nobody is waiting" (AC-32.2); after start with no bookings: "Nobody was booked on this class" (AC-33.7).
- **Error:** page: "We couldn't load this class. Try again." Row action failure: banner "That didn't save. Ana Ruiz is still marked Not marked. Try again."
- **Populated:** as prototype.
## Responsive
Handset: rows become cards (name, contact as `tel:`/`mailto:` links, attendance segmented control full width, cancel action in a "More" menu). Summary becomes 2 columns.
## Accessibility
Each radio group labelled with the customer name; contact links are real links; table captions; attendance change announced; destructive buttons name the person; no information in colour alone (No-show chip text + glyph).
## Open issues
OI-9: Waitlist rows have no per-row action for staff (ASSUMPTION-26: staff do not remove waitlist entries). Confirmed as designed.
