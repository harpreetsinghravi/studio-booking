# Navigation and sitemap: Studio Booking

Rules: layout-navigation.md (NN/g): one primary nav per area, labels are nouns users say, current page marked with `aria-current="page"`, no hidden-until-hover menus, same order everywhere. Public and customer pages share a **site header**; staff use the **back-office shell** (toolbar + side navigation). A person is a customer or staff, never both (ASSUMPTION-04), so there is no area switcher.

## 1. Sitemap
```
Public site (SCR-01, 02, 03, 04, 05, 06, 07, 10)
/                           Schedule (SCR-01)  [home]
/classes/:id                Class details (SCR-02)
/booking-rules              Booking rules (content page, C-08)         *proposed, not in 06-screens
/visit                      Visit and contact (content page, C-07)     *proposed, not in 06-screens
/privacy, /terms, /accessibility   Legal pages (SCR-10)
/sign-up                    Sign up (SCR-03)
/sign-in                    Sign in (SCR-04)
/confirm-email#token=       Confirm email (SCR-05)
/forgot-password            Forgot password (SCR-06)
/set-password#token=        Set password (SCR-07), used by customers and staff
Customer area (sign-in required)
/my/bookings                My bookings (SCR-08)
/my/account                 My account (SCR-09)
Back office (staff only, prefix /office)
/office/classes             Classes (SCR-11)  [staff home]
/office/classes/new         Class form: create (SCR-12); ?copyOf=:id for copy
/office/classes/:id         Class roster (SCR-13), with dialog SCR-14
/office/classes/:id/edit    Class form: edit (SCR-12)
/office/staff               Staff accounts (SCR-15), admin only
/office/profile             Staff profile (SCR-16)
System (any URL)            403, 404, error, signed out (SCR-17)
```
Routes with `*` are proposals: the owner's screen list has no Visit or Booking-rules page, but C-07 and C-08 need a home and the schedule intro links to them. Default: build them as two content pages with the SCR-10 layout. If rejected, the same text goes in the schedule footer and C-07/C-08 move to the schedule page.

## 2. Navigation per role

### Visitor (not signed in), public header
Wordmark (links to `/`) | Schedule | Booking rules | Visit | **Sign in** (quiet button). "Sign up" is offered on Sign in, on the class card ("Sign in to book") and in the footer, never as a second filled button in the header (one primary action per page). Footer: Privacy notice, Terms of booking, Accessibility statement, studio address and phone, demo notice repeated in the bar above the header (FR-07).

### Customer, public header
Schedule | Booking rules | Visit | **My bookings** | account menu "Ana Ruiz" with My account, Sign out. The account menu is a real disclosure button (`aria-expanded`), not hover. On handset the whole nav collapses behind a "Menu" button (disclosure, not `role="menu"`), 44 px targets, the sign-in/account item is last. Prototype (A2 fix): all nine public pages render the "Menu" button below 860 px and the account button "Ana Ruiz" (caret, `aria-expanded`, Esc closes and returns focus) with My account and Sign out on every customer page; behaviour lives in `prototype/nav.js`.
Unconfirmed customer: a persistent, non-modal banner under the header: "Confirm your email to book. Send the link again" (links to resend, SCR-05).

### Teacher
Lands on `/office/classes` after sign-in. Back-office shell:
- Toolbar: studio name | (spacer) | signed-in name and role | Profile | Sign out.
- Side navigation, grouped: **Classes** (Classes) · **Public site** (View schedule, opens `/` in the same tab, since a teacher has no customer area).
- Breadcrumbs on detail pages: Classes / class title / (Edit).

### Admin
Same as teacher plus group **Studio**: Staff accounts.

Handset (< 860 px): side nav becomes an `over` drawer opened by a "Menu" button in the toolbar (focus moves into the drawer, Esc closes, focus returns to the button).

## 3. Cross-area rules
| Case | Behaviour |
|---|---|
| Visitor requests `/my/*` | Sent to `/sign-in` with a return path; after sign-in returns to the requested page (US-17, AC-17.1). |
| Visitor requests `/office/*` | Sent to sign-in (AC-02.6, AC-02.1 lands on Classes). |
| Customer requests `/office/*` | Access refused page (403, SCR-17) (AC-02.5). No data is rendered. |
| Teacher requests `/office/staff` | Access refused (403) (AC-03.6). The nav item is not shown to teachers. |
| Another person's booking or account URL | "Not found" (FR-35), identical to a URL that does not exist. |
| Signed-in user opens `/sign-in` or `/sign-up` | Redirect to their home (customer: `/my/bookings`; staff: `/office/classes`). |
| Session expired | Signed-out page (SCR-17) with "Sign in again", returning to the same page. What was entered on the class form is kept in the tab's memory and given back only to the same person; a reload or a closed tab loses it. "Sign out" with unsaved entries asks first, and then keeps nothing (settles OI-3). |
| Back office links to the public site | Only "View schedule". Public site never links to the back office. |

## 4. Page titles (WCAG 2.4.2)
Pattern `<Page> | Fig Street Pottery` (public) and `<Page> | Fig Street Pottery back office`. Route changes move focus to the page `h1` and announce the title through the Angular router title strategy (SSR-ready, stack-decision §5).

## 5. Task flows that cross screens (primary)
1. **Visitor books**: SCR-01 → SCR-02 → (Sign in → returns) SCR-02 → Book → SCR-02 confirmation state ("Seat confirmed") with link to SCR-08.
2. **Waitlist**: SCR-02 (Full) → Join waitlist → SCR-02 shows "You're number 2 on the waitlist" → SCR-08.
3. **Teacher run-through of a class**: SCR-11 → SCR-13 → mark attendance (after start).
4. **Phone booking**: SCR-13 → "Book for a customer" (SCR-14 dialog) → back on SCR-13 with the new row focused and announced.
