# SCR-10 Legal page (privacy, terms of booking, accessibility; also Booking rules and Visit)
**Pattern:** Content (one layout, three legal pages; the content pages `/booking-rules` and `/visit` reuse it). **Routes:** `/privacy`, `/terms`, `/accessibility`. **Roles:** all. **Stories:** US-07 (AC-07.1, 07.2), US-40 (AC-40.1..40.4). Shell: G1.

## Wireframe
```
[Draft note] This text is a draft awaiting legal review. Effective {date}.
Privacy notice                         ON THIS PAGE
Plain-language summary box (3 bullets) 1 Who we are  2 What we collect ...
1 Who we are and how to contact us     (sticky list on desktop, collapsed disclosure on handset)
2 What we collect, why, how long  [retention table]
...
Last updated: {date}   Print this page
```
## Components
Draft note (info note, first element in `main`, required by AC-07.2), `h1`, summary box, table of contents (`nav aria-label="On this page"`), sections `h2` with ids, retention table (real `<table>` with caption), "Print this page" button, last-updated line. Measure 66 ch; body 17 px.
## Content structure (copy lives in content inventory C-14..C-16)
- **Privacy (AC-40.1/40.2):** who we are and contact; what we collect, why, legal basis, how long; who receives it (hosting, email processors); no selling, sharing or tracking; cookies (strictly necessary only); your rights and how to use them (link to My account for download and close); Do Not Track; changes; adults only; effective date. Retention table: bookings, waitlist and attendance 24 months then anonymised; unconfirmed accounts 7 days after the latest sign-up; inactivity 24 months with a 30-day warning; logs, email records, backups 30 days. Until the daily run works (4b), it says that automatic deletion isn't switched on yet and starts before the site opens to real customers (AC-40.2).
- **Terms of booking (AC-40.3):** booking is free, price paid at the studio; one seat per customer per class; cancel online until 24 hours before with a **worked example** ("Pinch pots, Sat 16 Jan 10:00 AM EST: cancel online until Fri 15 Jan 10:00 AM EST. After that, call the studio."); late cancellation by phone, no fee or no-show charge; waitlist closes 2 hours before the start; if the studio cancels a class; no cooling-off period; no "void where prohibited" wording.
- **Accessibility statement (AC-40.4):** WCAG 2.2 AA, date of last test, known limitations, "Email hello@example.com or call (212) 555-0147. We reply within 5 business days."
- **Booking rules (C-08):** how to book, the cancel-by rule with the DST example in words, waitlist and automatic seats, arriving late, what to bring.
- **Visit (C-07):** address, hours, step-free access, payment methods at the studio, contact.
## States
Loading: skeleton headings and paragraphs. Empty: n/a (static). Error: "We couldn't load this page. Try again, or email hello@example.com." Populated.
## Responsive / A11y
TOC collapses to a disclosure button on handset. Headings are a strict hierarchy; tables have captions and header cells; link text is descriptive; print stylesheet removes header/nav and shows URLs for links; the draft note is text, not an image.
## Open issues
OI-6: legal copy is draft and needs qualified review before launch (obligations.md); design does not change when copy lands.
