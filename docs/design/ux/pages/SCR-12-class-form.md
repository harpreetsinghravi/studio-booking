# SCR-12 Class form (create, edit, copy)
**Pattern:** Form (prototype: `prototype/office/class-form.html`, edit state with locked time and a capacity error). **Routes:** `/office/classes/new`, `/office/classes/new?copyOf=:id`, `/office/classes/:id/edit`. **Roles:** teacher, admin. **Stories:** US-08 (AC-08.1..08.8), US-12 (AC-12.1..12.5), US-13 (AC-13.1, 13.2), US-30 (AC-30.1..30.4). Shell: G2.

## Wireframe
```
Classes / Wheel throwing basics / Edit
Edit class
[1 problem to fix] Capacity: 8 people are booked. Lowest allowed: 8
(i) The start time and length are locked. People are booked or waiting...
ABOUT THE CLASS  Title* | Description* | Teacher*
WHEN             Date* | Start time (New York)* | Length*
SEATS AND PRICE  Capacity* | Price, paid at the studio (optional)
-------------------------------------------------- sticky footer
                                       [Cancel]  [Save changes]
```
## Components
`app-page-header`, `app-error-summary`, `mat-form-field` (outline) with native date, time and select controls, info banner, sticky action footer, unsaved-changes guard (`app-confirm-dialog` "Leave without saving? Your changes to Wheel throwing basics will be lost." [Keep editing] [Leave]).
## Fields
| Field | Type | Required | Validation / message |
|---|---|---|---|
| Title | text | yes | 3 to 80 chars: "Title must be 3 to 80 characters" (AC-08.3) |
| Description | textarea | yes | 10 to 1,000 characters; help "What people will make, and what to wear or bring. 10 to 1,000 characters."; on edit only, also "Changes are not emailed to people who have booked." (AC-12.1) |
| Teacher | select | yes | only Active staff (AC-08.5); if the current teacher was deactivated the form shows "Mira Chen (no longer on the team)" and requires choosing another |
| Date | date | yes (not on copy until set) | "Choose a start time in the future" (AC-08.2); copy without start: "Enter a start date and time" (AC-13.2) |
| Start time | native time input, 5-minute steps (field rules) | yes | other minutes: "Start times go in 5-minute steps, for example 6:30 PM or 6:35 PM"; nonexistent: "This time doesn’t exist on Sun 14 Mar 2027 because clocks go forward at 2:00 AM. Choose another time." (AC-08.7); ambiguous: "This time happens twice on Sun 7 Nov 2027 because clocks go back at 2:00 AM. Choose another time." (AC-08.8). In the error list these two start with "Start time: " |
| Length | native select, 30 minutes to 8 hours in 15-minute steps (RULE-13), in words ("2 hours", "1 hour 30 minutes") | yes | the list holds only allowed lengths, so the range is help text: "30 minutes to 8 hours." The server refuses anything else (AC-08.3) |
| Capacity | number 1 to 30 | yes | "Capacity must be 1 to 30" (AC-08.3/08.4); below booked: "8 people are booked. Lowest allowed: 8" (AC-30.2); equal allowed (AC-30.3) |
| Price | currency, USD | no | "Enter a price like 45 or 45.50"; empty = no price shown (AC-10.2) |
The time is always entered in studio time and the label says "New York". Preview under the fields (live region off; read on demand):
- Normal: "Ends Tue 12 Jan 2027, 8:30 PM EST. Customers can cancel online until Mon 11 Jan 2027, 6:30 PM EST." The end always has its date, so an end on the next day is clear.
- Start within 24 hours: "Ends {…}. This class starts in less than 24 hours, so this booking can't be cancelled online."
- Start in the past: "Ends {…}." only. A time that doesn't exist or happens twice has no preview.
## Locked state (AC-12.3)
Date, Start time and Length are disabled, with the banner "The start time and length are locked. People are booked or waiting on this class. To change the time, cancel the class and create a new one." and a link "Cancel this class" (to SCR-13). After start (AC-12.4): the whole form is read-only with "This class has started and can't be edited."
## Actions
| Label | Role | Result |
|---|---|---|
| Save changes / Create class (primary, one) | teacher, admin | Create: roster page of the new class, status "Class created. It's on the public schedule." Edit: back to roster "Changes saved." Raising the capacity: "Capacity saved. 10 booked, 1 waiting." (AC-30.1; the numbers come with the answer. How many moved up isn't said, because the answer doesn't tell) |
| Cancel | | returns without saving (guard if dirty) |
## States
- **Loading:** skeleton form (edit/copy fetch).
- **Empty:** create form blank with defaults (capacity 8 ⚠️ studio default, to confirm).
- **Error:** summary + inline. "We couldn't save this class. Nothing was changed. Try again." only when the server is known to have refused the request.
- **Answer lost** (no answer or a server error after "Create class"): the page looks for the class on the public schedule. It never claims success from that search, because an older class can look the same.
  - A class like it is there: "We couldn't confirm whether this was saved. A class with this title, time and teacher is already on the schedule. Check it before you create another." with the link "See that class (opens in a new tab)".
  - None found, or the search fails: "We couldn't confirm whether the class was saved. Check the public schedule (opens in a new tab) before you try again."
  - On another press, the page looks for the unanswered class first, and doesn't send again a class it has found.
  - Edit (1b): the page reads the class again and reports what it finds, as SCR-15 does. It never says "Nothing was changed" while the outcome is unknown.
- **Session ended:** the entries, and what may already have been sent, are kept in the tab's memory and given back only to the same person after sign-in; a reload or a closed tab loses them. "Sign out" with unsaved entries asks first.
- **Populated:** as wireframe.
## Responsive
Two columns of fields ≥ 860; one column below; sticky footer stays but never covers fields (scroll-padding-bottom 96 px, WCAG 2.4.11).
## Accessibility
Error summary gets focus on failed save and links to fields; disabled fields have visible reason text via `aria-describedby` (not just disabled styling); required marked with text "(required)" in the label visually and in name; date, time and select controls are native, so they can be typed and work with every input method.
## Open issues
OI-8: Length and capacity limits come from RULE-13; copy the numbers verbatim in build.
