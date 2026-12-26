# SCR-11 Classes (back office)
**Pattern:** List (prototype: `prototype/office/class-list.html`). **Route:** `/office/classes`. **Roles:** teacher, admin. **Stories:** US-11 (AC-11.1..11.4), US-13 (AC-13.1), US-14 (AC-14.1, 14.2), US-31 (entry to cancel). Shell: G2.

## Wireframe
```
Classes                                                  [ Create a class ]
Upcoming and the last 30 days. It is Tue 12 Jan 2027, 7:05 PM EST (prototype sample time).
[ Upcoming (5) ] [ Last 30 days (4) ]    a class moves to "Last 30 days" when it starts
Teacher [All teachers v]
+---------------+---------------------+---------+--------+--------+----------+------+
| Class         | Starts              | Teacher | Booked | Waiting| Status   |      |
| Pinch pots    | Sat 16 Jan 10:00 AM | Mira    | 6 / 6  | 1      | ● Full   | Open roster |
+---------------+---------------------+---------+--------+--------+----------+------+
                                             Rows per page 10   1-5 of 5  < >
```
## Components
`app-page-header`, tabs (`nav` of links, not `mat-tab` content), one native select for the teacher (kept in the address as `?teacher=`), `app-data-table` (server paging, fixed order by start), `app-status-chip`, row actions menu (`mat-menu`): Open roster, Edit, Copy, Cancel class (not on started classes), Delete (only while nobody is booked or waiting). Handset: card list (title, time, teacher, "8 / 8 booked, 2 waiting", chip).
## Columns
Class (title link + price and length), Starts (relative for the next 48 h "Tomorrow, 6:30 PM", absolute otherwise; tooltip full date with zone), Teacher, Booked ("8 / 8", right-aligned), Waiting (right-aligned), Status chip (Scheduled • ok, Full ● warn, Cancelled × neutral, Ended neutral on the "Last 30 days" tab).
The teacher list holds active staff (`GET /staff/teachers`). Classes of someone who has left appear under "All teachers". The tab counts follow the filter, and choosing a teacher goes to the first page. "See classes" in SCR-15 opens the list with that teacher chosen. The teacher filter and the price arrive in 3c (change proposal 2, D2; moved by change proposal 3).
## Actions
| Label | Role | Confirmation | Result |
|---|---|---|---|
| Create a class (primary) | teacher, admin | | SCR-12 |
| Copy | teacher, admin | | SCR-12 prefilled with empty start (AC-13.1) |
| Delete | teacher, admin | `app-confirm-dialog` "Delete Pinch pots? Nobody has booked it, so nothing else is affected." (AC-14.1). If it has had a booking, the dialog says so and offers [Keep class] (filled) and [Cancel class] (red outline) (AC-14.2). That button keeps its name, as everywhere: it opens the question of SCR-13 | row removed, status "Pinch pots deleted." with no undo |
| Cancel class | teacher, admin | see SCR-13 | The row says Cancelled at once; above the list "Pinch pots is cancelled. 10 people were emailed." |
## States
- **Loading:** table skeleton rows (10).
- **Empty (AC-11.3):** "No classes yet" + "Create your first class so people can book it." [Create a class]. With a teacher chosen and no match: "Mira Chen has no upcoming classes." or "Mira Chen has no classes in the last 30 days." [Show all teachers].
- **Error:** `app-error-state` "We couldn't load the classes. Try again." [Try again].
- **Populated:** table.
## Responsive
Below 68.75em (1100 px at normal text size, sooner with larger text): cards; the teacher select stays visible above them. From there on the table. With large text it scrolls sideways in its own container, and the class column stays in view.
## Accessibility
`caption` (sr-only), `scope="col"`; row action buttons carry class context; tab and teacher changes announce result count via `role="status"` ("6 classes"); row click target is the title link (not the whole row) to keep text selectable and avoid nested interactive; no customer data on this page (FR-90).
## Open issues
None. OI-7 settled (change proposal 2): two tabs.
