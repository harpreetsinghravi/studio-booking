# SCR-11 Classes (back office)
**Pattern:** List (prototype: `prototype/office/class-list.html`). **Route:** `/office/classes`. **Roles:** teacher, admin. **Stories:** US-11 (AC-11.1..11.4), US-13 (AC-13.1), US-14 (AC-14.1, 14.2), US-31 (entry to cancel). Shell: G2.

## Wireframe
```
Classes                                                  [ Create a class ]
Upcoming and the last 30 days. It is Tue 12 Jan 2027, 7:05 PM EST (prototype sample time).
[ Upcoming (5) ] [ Last 30 days (4) ]    a class moves to "Last 30 days" when it starts
Search [____]  Teacher [All v]  Status [Any v]      (chips for active filters)
+---------------+---------------------+---------+--------+--------+----------+------+
| Class         | Starts              | Teacher | Booked | Waiting| Status   |      |
| Pinch pots    | Sat 16 Jan 10:00 AM | Mira    | 6 / 6  | 1      | ● Full   | Open roster |
+---------------+---------------------+---------+--------+--------+----------+------+
                                             Rows per page 10   1-5 of 5  < >
```
## Components
`app-page-header`, tabs (`nav` of links, not `mat-tab` content), `app-filter-bar` (search + 2 filters), `app-data-table` (server paging and sort by Starts), `app-status-chip`, row actions menu (`mat-menu`): Open roster, Edit, Copy, Cancel class (not on started classes), Delete (only if never booked). Handset: card list (title, time, teacher, "8 / 8 booked, 2 waiting", chip).
## Columns
Class (title link + price and length), Starts (relative for the next 48 h "Tomorrow, 6:30 PM", absolute otherwise; tooltip full date with zone), Teacher, Booked ("8 / 8", right-aligned), Waiting (right-aligned), Status chip (Scheduled • ok, Full ● warn, Cancelled × neutral, Ended neutral on the "Last 30 days" tab).
## Actions
| Label | Role | Confirmation | Result |
|---|---|---|---|
| Create a class (primary) | teacher, admin | | SCR-12 |
| Copy | teacher, admin | | SCR-12 prefilled with empty start (AC-13.1) |
| Delete | teacher, admin | `app-confirm-dialog` "Delete Pinch pots? Nobody has booked it, so nothing else is affected." (AC-14.1). If it has ever had a booking: menu item absent; roster page offers Cancel class instead (AC-14.2) | row removed, status "Pinch pots deleted." with no undo |
| Cancel class | teacher, admin | see SCR-13 | |
## States
- **Loading:** table skeleton rows (10).
- **Empty (AC-11.3):** "No classes yet" + "Create your first class so people can book it." [Create a class]. With filters active and no match: "No classes match your filters." [Clear filters].
- **Error:** `app-error-state` "We couldn't load the classes. Try again." [Try again].
- **Populated:** table.
## Responsive
Handset < 860: cards; filters collapse behind a "Filters" disclosure button with count. Table horizontally safe (overflow-x container) between 860 and 1100.
## Accessibility
`caption` (sr-only), `scope="col"`, `aria-sort`; row action buttons carry class context; tab and filter changes announce result count via `role="status"` ("6 classes"); row click target is the title link (not the whole row) to keep text selectable and avoid nested interactive; no customer data on this page (FR-90).
## Open issues
OI-7: "Upcoming and last 30 days" is two tabs here, to meet "recent classes" in AC-11.1 without a mixed list; confirm with the owner.
