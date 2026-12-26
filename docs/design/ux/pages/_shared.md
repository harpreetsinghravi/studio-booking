# Shared page rules (referenced by every SCR spec)

## G1. Public shell (SCR-01..10, 17 when public)
Order in DOM and tab order: skip link ("Skip to the main content") → demo bar (FR-07, text: "Demo studio. Classes, teachers and people are sample data.") → site header (wordmark, nav, sign-in or account menu) → `<main id="main">` (one `h1`) → footer (address, phone, email, legal links). Landmarks: `header`, `nav aria-label="Main"`, `main`, `footer`. Title: `<Page> | Fig Street Pottery`. On route change focus moves to `h1` (`tabindex="-1"`).

## G2. Back-office shell (SCR-11..16)
Toolbar → side nav (`nav aria-label="Back office"`) → `main` → none. `app-shell`, `app-page-header` (h1, optional status chip, actions; one filled primary), breadcrumbs on detail pages.

## G3. Time-rule messages (RULE-04..09; times always "Tue 12 Jan 2027, 6:30 PM EST", FR-06, without the visible year on SCR-01 rows (AC-09.1); computed server-side, shown verbatim)
| Situation | Copy | Where |
|---|---|---|
| Cancel-by before booking (free to cancel) | "If you book now, you can cancel online until {Mon 11 Jan 2027, 6:30 PM EST}." (success-styled note "Free to cancel") | SCR-02 card, before the button |
| Booking after the cancel-by time (FR-32) | Warning note "Can't be cancelled online": "This class starts in less than 24 hours, so this booking can't be cancelled online. To cancel later, call the studio on (212) 555-0147." Button label becomes "Book anyway"; first press opens the confirm step in place (not a modal), second confirms | SCR-02; the first sentence also in the SCR-12 preview |
| Class ends on another day | "11:00 PM – Sat 6 Mar, 7:00 AM EST": the end names its day | Wherever start and end are shown as a range (SCR-01, SCR-02) |
| Booked, before cancel-by | "Cancel online until {…}" next to the Booked chip | SCR-08, SCR-02 |
| Booked, after cancel-by | SCR-08: "Too late to cancel online. To cancel, call the studio on (212) 555-0147." SCR-02: "Too late to cancel online. Please call the studio on (212) 555-0147." No cancel button | SCR-08, SCR-02 |
| Cancel refused by server after the line passed (FR-38) | Error banner "Too late to cancel online. Please contact the studio." + phone number; booking stays Booked | SCR-08 |
| Promoted from waitlist after the 24-hour mark (RULE-09) | Booked chip + "You have a seat from the waitlist." "Cancel online until {Tue 12 Jan 2027, 4:30 PM EST}" | SCR-08, SCR-02 |
| Class full, waitlist open | "If a seat comes free, we book it for you. We don't ask first; we email you." and "The waitlist closes {Sat 16 Jan, 8:00 AM EST}." (full text in SCR-02) | SCR-02, SCR-01 row ("Waitlist open until Sat 16 Jan, 8:00 AM EST") |
| Waitlist closed, class still full (FR-42) | Note: "The waitlist for this class has closed. If a seat comes free, you can still book it here." No waitlist button | SCR-02; row shows "Full" + "Waitlist closed" |
| Waitlist join refused at cut-off | Error: "The waitlist for this class has closed." | SCR-02 |
| Free seat after cut-off (FR-46) | Normal "Book a seat" | SCR-02 |
| Waiting entry closed without a seat (AC-29.3) | Past list: "Waitlist closed, no seat" | SCR-08 |
| Seat just taken (AC-19.1/2) | Error note: "This class has just filled up." plus "Join the waitlist" if before the cut-off; none after | SCR-02 |
| Class has started | "This class has already started." no actions | SCR-02 |
| DST week | The zone abbreviation in each time changes (EST/EDT); the FAQ says "24 hours is counted as real elapsed time, so across the March clock change the clock reading shifts by an hour". The page never shows a computed clock difference | SCR-10 content page, FAQ |

## G4. Seat indicator (all public lists)
Always text first: "3 seats left", "1 seat left", "Full", "Cancelled". Any ring, gauge or tile number is decorative (`aria-hidden`) and repeats the text. Never colour alone.

## G5. Four states, public data views
- **Loading:** skeleton rows with the final row height (no layout shift, CLS ≤ 0.1); region `aria-busy="true"`; after 5 s add text "Still loading. Check your connection." Spinners are not used for lists.
- **Empty:** specific message + next action (per screen).
- **Error:** `app-error-state`: what failed, what to do, "Try again" button, studio phone. Announced with `role="alert"`; focus stays where it was unless the whole page failed (then h1).
- **Populated.**

## G6. Forms (forms-and-errors.md, GOV.UK)
Visible labels above fields, hints outside the field, no placeholder labels, `autocomplete` tokens, `inputmode`. Validate on submit; after first error validate on blur; the error summary (`app-error-summary`, `role="alert"`, focus moves to it) lists each error as a link to its field; each field shows "Error:" prefix text, `aria-invalid="true"`, `aria-describedby`. No data is cleared on error. Buttons: specific verbs, never "Submit". Double-submit is disabled while a request is in flight and announced "Saving…" (AC-18.7).

## G7. Dialogs
Native `<dialog>`/Material dialog: label = title, focus to the first field or to the safest button (Cancel for destructive), Esc closes, focus returns to the trigger, `app-confirm-dialog` names the object and the consequence ("Cancel Ana Ruiz's booking for Pinch pots?"). A question that doesn't fit its window (small screen, large text) opens at its title instead: the title takes the focus, and Tab reaches the safest button.
