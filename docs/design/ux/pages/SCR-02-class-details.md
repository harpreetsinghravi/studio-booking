# SCR-02 Class details
**Pattern:** Detail, art-directed (prototype: `prototype/directions/*/class.html`). **Route:** `/classes/:id`. **Roles:** visitor, customer, teacher, admin. **Stories:** US-10 (AC-10.1..10.3), US-17 (AC-17.1), US-18 (AC-18.1..18.9), US-19 (AC-19.1..19.3), US-21, US-26 (AC-26.1..26.9), US-27 (AC-27.1). Shell: G1.

## Wireframe (desktop)
```
Schedule / Wheel throwing basics
Wheel throwing basics                         +----------------------------+
Lead paragraph.                               | WHEN  Tue 12 Jan 2027      |
WHAT YOU WILL MAKE ...                        |       6:30 PM-8:30 PM EST  |
GOOD TO KNOW (list)                           | SEATS oooooo... 3 left of 8|
YOUR TEACHER Mira Chen ...                    | PRICE $45, paid at studio  |
                                              | [Free to cancel] If you    |
                                              | book now ... until Mon 11  |
                                              | Jan 2027, 6:30 PM EST.     |
                                              | [ Book a seat ]            |
                                              +----------------------------+
```
Handset: the booking card comes **first** (above the article) so the action is above the fold; article follows.

## Components
`app-page-header` (h1 = class title), booking card (`aside aria-labelledby`), seat indicator (G4), `app-status-chip`, notes (info/warn/error styles), `app-confirm-dialog` not used (in-place confirm step), `app-empty-state` (not found), `app-error-state`.

## Card variants by viewer state (exactly one primary action)
| State | Card content | Primary action |
|---|---|---|
| Visitor, seats left | Facts + free-to-cancel note computed as if booking now | **Sign in to book** (returns here, AC-17.1); secondary text link "New here? Create an account" |
| Customer, Unconfirmed (RULE-19) | Facts + warn note "Confirm your email address to book." | **Send the link again** (AC-18.3) |
| Customer, seats left, before cancel-by | Facts + success note | **Book a seat** → success state below |
| Customer, seats left, after cancel-by (AC-18.4) | Warn note (G3) | **Book anyway** (second step: "Yes, book this seat" and "Go back") |
| Customer, already booked | Chip "• Booked", "Cancel online until {…}" or "Too late..." (G3) | None filled; outline **Cancel booking** (danger) opens confirm "Cancel your booking for Wheel throwing basics on Tue 12 Jan?" [Keep my seat] [Cancel booking]. Primary = none; page then has no filled button, which is allowed because the booking exists |
| Customer, full, before cut-off | Note "Full..." (G3) | **Join the waitlist** |
| Customer, on waitlist | "• Waitlist position 2" + "We'll email you if a seat comes free. The waitlist closes {…}." | outline **Leave the waitlist** (confirm in place: "Leave the waitlist for Pinch pots?") |
| Customer, full, after cut-off | Note "The waitlist for this class has closed..." | none |
| Any viewer, full, until joining exists (increment 3a) | "This class is full." | none; link "See other classes" |
| Class Cancelled (FR-04) | Chip "× Cancelled", "This class has been cancelled."; on a handset shown under the title | none; link "See other classes" |
| Class started | "This class has already started."; on a handset shown under the title | none; link "See other classes" |
| Teacher or admin | Facts + link "Open roster" (to SCR-13) | none (cannot book) |

## Data
Title, description, what you will make, what to bring, access info, teacher name and one-sentence bio, start–end with zone, seats left of capacity, price (omitted if none, AC-10.2), cancel-by preview (server-computed).
"Good to know" holds only sentences that are true of every class: "Wear clothes you do not mind getting clay on. We provide aprons.", "The studio is step-free from the street, and the accessible washroom is on the same floor.", "Arrive five minutes early." The prototype's "No experience needed." and "Short nails help." are left out. The studio owner still approves the sentences (open-issues OI-D5).

## Actions and results
Book: `POST` then card swaps to success note "Seat confirmed. We've emailed the details to ana@example.com. Cancel online until {…}" (`role="status"`, focus stays on the card heading), seat text updates, link "See my bookings". Concurrency (AC-19.1/19.2): error note "This class has just filled up." plus [Join the waitlist] if before the cut-off (AC-19.3: none after). Duplicate press ignored (AC-18.7). Already booked (AC-18.2): "You're already booked for this class." Class cancelled mid-flow (AC-18.6): "This class has been cancelled." Started (AC-18.5): "This class has already started."
Join waitlist: success "You're number 1 on the waitlist" (AC-26.1). Refusals: free seat exists "A seat is free now. Book it instead." + [Book a seat] (AC-26.3); already on it "You're already on the waitlist for this class" (AC-26.6); Unconfirmed "Confirm your email address to join the waitlist" (AC-26.7); closed "The waitlist for this class has closed." (AC-26.5).
Leave: "You left the waitlist for Pinch pots." Positions of others update on their next view.

## States
- **Loading:** skeleton for title, 3 paragraphs and the card (fixed height).
- **Empty / not found (AC-10.3):** page "Class not found. That class may have been removed or the link may be wrong." [See the schedule]. HTTP 404 semantics, title "Class not found | Fig Street Pottery". Also used for ids of other people's records where relevant (FR-35).
- **Page failed to load:** heading "We couldn't load this class", "Check your connection and try again. Or call the studio on (212) 555-0147." [Try again]. It says nothing about a booking.
- **Error (a booking action failed):** card-level error: "We couldn't complete that. Your booking has not been changed. Try again, or call (212) 555-0147." [Try again].
- **Populated:** above.

## Responsive
Desktop two columns (article | sticky card 380 px). Below 860: single column in DOM order (title, then content, then the booking card), so reading order equals visual order (WCAG 1.3.2; A2 fix, the card is no longer reordered above the `h1`). A "Book a seat: 3 left, $45" jump link under the `h1` reaches the card, and the card heading names the class ("Book Wheel throwing basics, Tue 12 Jan"). Sticky card disabled on handset (no obscured focus, WCAG 2.4.11).

## Accessibility
Focus order: nav, breadcrumb, h1, article, booking card (card appears after article in DOM on desktop, before on handset via order; DOM order must match reading order, so the card is placed **before** the article in the DOM and positioned right with CSS grid). Action outcomes announced in a single `role="status"` region; errors `role="alert"`. Buttons name the class for screen readers only where several exist on the page (not here). The disabled-looking states are text, not disabled buttons, where an action does not exist. 24 px minimum target (2.5.8) met (44 px).

## Open issues
OI-2: Teacher bio and "What you will make" are extra class fields the data model may not have (06-screens lists description only). Default: all in `description` as simple paragraphs; "Good to know" is a studio-wide block (C-07/C-08), not per class.
