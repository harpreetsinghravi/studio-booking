# SCR-14 Book for a customer (dialog on SCR-13)
**Pattern:** Dialog (form in `mat-dialog`, 560 px, full-screen sheet on handset). **Opens from:** SCR-13 "Book for a customer". **Roles:** teacher, admin. **Stories:** US-24 (AC-24.1..24.6).

## Wireframe
```
Book for a customer                                    [x Close]
Class: Pinch pots, Sat 16 Jan 2027, 10:00 AM EST. 2 seats left.
 Find a customer*  [ ruiz                 ]   Type at least 3 letters of a name or email.
 Results (max 10)  (o) Ana Ruiz  ana@example.com
 [Cancel]                                   [ Book Ana Ruiz ]
```
When the class is full and before the cut-off the primary reads **Add Ana Ruiz to the waitlist**; after the cut-off with a free seat it books normally.
## Components
`mat-dialog` (`role="dialog"`, `aria-labelledby`), combobox pattern (WAI-ARIA APG: `role="combobox"` + `listbox`, `aria-activedescendant`) or radio list for ≤ 10 results (default: radio list, simpler and robust), live results count, buttons.
## Behaviour
Search starts at 3 characters, debounced 300 ms; fewer: hint "Type at least 3 letters" (AC-24.3), no results. No match: "No customer found" and no create option (AC-24.5; text adds "Customers need to sign up themselves."). Only Active customers appear; Unconfirmed show as disabled with "Email not confirmed". Already booked (AC-24.4): "Ana Ruiz is already booked for this class" (shown when selected). Success: dialog closes, SCR-13 shows the new row, `role="status"` "Ana Ruiz is booked. She was emailed." (AC-24.1) or "Ana Ruiz is number 3 on the waitlist" (AC-24.2). Concurrency: "This class has just filled up. Add Ana to the waitlist instead?" with the changed primary.
## States
Loading: results show "Searching…". Empty: initial hint. Error: "We couldn't search. Try again." / "That didn't save. Nothing was booked. Try again." Populated: results.
## A11y
Focus to the search field on open; Esc closes; focus returns to the "Book for a customer" button; results announced "3 customers found"; selection via arrow keys and Space; names include email so same-named people are distinguishable. Customers cannot reach it (AC-24.6); no list of all customers is ever shown (FR-90).
## Open issues
None.
