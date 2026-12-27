# SCR-01 Schedule (public home)
**Pattern:** List (card/row list on handset), art-directed to the chosen direction (prototype: `prototype/directions/*/schedule.html`). **Route:** `/`. **Roles:** visitor, customer, teacher, admin. **Stories:** US-09 (AC-09.1..09.7), US-26 (waitlist entry point), US-31 (cancelled display; AC-31.2). Shell: `_shared.md` G1.

## Wireframe (direction A, desktop)
```
[Demo studio. Classes, teachers and people are sample data.]
(o) Fig Street Pottery        Schedule  Booking rules  Visit  [Sign in]
------------------------------------------------------------------------
Clay classes in Brooklyn.                         ,--.  vessel drawing
Book a seat, pay at the studio.                  (rings)
Small groups ... Booking online is free, and you pay the class price at the studio.
------------------------------------------------------------------------
THIS WEEK AND NEXT ------------------------------------------------------
12  Wheel throwing basics            oooooo...   3 seats left   [Book a seat]
TUE 6:30 PM-8:30 PM EST . 2 h . Mira   $45, paid at the studio
16  Pinch pots                       oooooooo    Full   [Join the waitlist]
SAT ...                              $35, paid at the studio
                                     Waitlist open until Sat 16 Jan, 8:00 AM EST
WEEK OF 18 JANUARY ------------------------------------------------------
24  ~~Tile making and glaze tests~~              Cancelled
SUN ...                                          Not taking place
Times are New York time. Classes are for adults, 18 and over. You can cancel online until 24 hours before a class; after that, call the studio on (212) 555-0147.
Footer: address . phone . Privacy . Terms . Accessibility
```
Handset: one column; date numeral left (72 px), title/time/teacher, seat text, action full-width below (every row, including Full rows, shows its price; the prototype A vessel drawing is hidden on handset so the first class is in the first screen). Nav is a "Menu" disclosure button.

## Components
`app-shell` (public), `app-page-header` (intro h1), class row (list item: date block, title link, meta, seat indicator G4, action), `app-empty-state`, `app-error-state`, week group heading (`h2`). Not a table: a list (`<ol>`), because rows are not comparable columns for assistive tech.

## Data and behaviour
Classes with start ≥ now, in start order, class leaves the list at start (RULE-15, AC-09.3/09.4). Group by week with `h2`. Server-paged by window: first 20 classes, "Show more classes" button (appends, announces "10 more classes loaded", focus on first new row) when more exist. Each row: date numeral + month + weekday (the year is in the row's text for screen readers, AC-09.1), start–end with zone, duration, teacher, seats text, price "$45, paid at the studio" on every row, Full rows included (omitted if the class has no price, AC-10.2, and on Cancelled rows). A Full row also says "Waitlist open until {Sat 16 Jan, 8:00 AM EST}" while the waitlist is open (from increment 3a).

## Actions
| Label | Role | Result |
|---|---|---|
| Book a seat | visitor, customer | Opens SCR-02 (the booking happens there; visitors reach sign-in first, US-17). One filled button per **row** is acceptable only because the page has no single primary action; to respect "one primary", rows use the filled style only for the first bookable row and outline style for the rest ⚠️ open issue OI-1 (prototype fills all; recommended: outline all rows, filled only on SCR-02) |
| Join the waitlist | visitor, customer | Opens SCR-02 |
| (Cancelled) | all | No action; row shows "Cancelled" with "Not taking place" below it, title struck through |
Teacher/admin see the same page plus a quiet "Back to classes" link in the header (nav "Classes"); they cannot book.

## States
- **Loading:** 5 skeleton rows, 96 px each.
- **Empty (AC-09.5):** "No classes scheduled yet. Check back soon." + studio phone and email + link "Read the booking rules".
- **Error:** "We couldn't load the schedule. Check your connection and try again. Or call the studio on (212) 555-0147." [Try again].
- **Populated:** as the wireframe. Full class: "Full" + waitlist action while before the cut-off; after the cut-off the action is "See class" and the row says "Full. Waitlist closed".

## Responsive
Handset < 600: stacked rows, 44 px actions, nav behind "Menu". Tablet 600–859: same stack with 2-column meta. Desktop ≥ 860: 4-column row.

## Accessibility
Focus order: skip link, nav, first row title, row action, …; each action has hidden context text ("Book a seat: Wheel throwing basics, Tuesday 12 January"). Seat count read as text; rings `aria-hidden`. "Show more" announces via live region (`role="status"`). `h1` once; week headings `h2`. Contrast per tokens.md. Reduced motion: seat rings do not animate.

## Open issues
OI-1 above. Price shown as whole dollars; if price has cents show "$45.50".
