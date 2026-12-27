# SCR-09 My account
**Pattern:** Settings (left section nav on desktop, stacked sections on handset). **Route:** `/my/account`. **Roles:** customer (own only; others' ids answer Not found, AC-25.3, AC-34.4, AC-35.3, AC-36.3, AC-37.5). **Stories:** US-25, US-34, US-35, US-36, US-37. Shell: G1.

## Wireframe
```
My account
 Your details | Email | Password | Your data | Close account     (section nav; each is an h2 anchor)
 YOUR DETAILS   Name* [Ana Ruiz]   Phone [555-0142]   [Save details]
 EMAIL          Current: ana@example.com   New email* [ ]  [Send confirmation link]
 PASSWORD       Current* [ ]  New* [ ]  Confirm* [ ]  [Change password]
 YOUR DATA      Download a copy of everything we hold about you (JSON).  [Download my data]
 CLOSE ACCOUNT  (danger zone, bordered) ... [Close my account...]
```
One primary per **section** is unavoidable in settings; each section has its own outline-or-filled "Save" while the page has no global primary (ux-patterns Settings).
## Sections and fields
| Section | Field | Validation / copy |
|---|---|---|
| Details | Name | "Enter your name" (AC-25.2) |
| | Phone (optional) | "Enter a phone number, for example 555-0142"; success "Details saved." (AC-25.1) |
| Email | New email | invalid "Enter an email address like name@example.com"; in use "This email address is already in use" (AC-34.3); success "We've sent a confirmation link to ana.ruiz@example.com. You'll keep signing in with ana@example.com until you confirm. If nothing arrives in a few minutes, try again in an hour." (AC-34.1/34.2; the same over the hourly limit, NFR-12) |
| Password | Current, New, Confirm | wrong current "Your current password is incorrect" (AC-35.2); "Use at least 15 characters"; success "Password changed. Your other sessions were signed out." (AC-35.1); if an email change was waiting, it adds "Your email change was cancelled. Ask for it again if you still want it." (FR-25, change proposal 2) |
| Your data | | "Download my data" produces a JSON file: name, email, phone, sign-up date, bookings, waitlist entries, attendance (AC-36.1/36.2). Text: "The file opens in any text editor." |
| Close account | Password to confirm | Heading "Close your account". Consequences list (specific): "Your name, email and phone are erased now. Your future bookings (2) are cancelled, even inside 24 hours, and waitlist places are removed. We won't email you about those cancellations. This can't be undone. You can sign up again later with the same email, with no history." Field "Enter your password to confirm"; button **Close my account** (danger) opens `app-confirm-dialog` "Close Ana Ruiz's account?" [Keep my account] (default) [Close account]; wrong password "Your password is incorrect. Your account is still open." (AC-37.4). Success: signed out, page "Your account is closed" with email notice (AC-37.1) |
## States
Loading: skeleton of the details form. Empty: not applicable (always populated). Error: section-level `app-error-summary`, "Nothing was changed". Populated.
**Another account signed in** (409 `different-account` from saving details, changing the email or closing the account; ADR-009): the page, the open dialog and everything typed go, because they belong to the person before. The page asks again who is signed in, loads for that person, and says above the sections (`role="alert"`, takes the focus): "A different account is signed in. You're now signed in as {name}. Nothing was changed." Nobody signed in: the signed-out page. Staff: the access-refused page. The same person back: the page loads again, with "Nothing was changed. Try again." The check fails: the page's load error with [Try again], and no form.
Each form sends the id of the account it was loaded for, never of whoever is signed in at the press.
## Responsive
Section nav becomes in-page links at the top (handset: plain list). Forms single column.
## Accessibility
Each section `h2` with `aria-labelledby`; success messages `role="status"`; download link states file type and size ("JSON, about 2 KB"); destructive section not colour-only (word "Danger zone" is **not** used; heading says "Close your account" plus consequences); dialog per G7.
## Open issues
OI-5: Deletion confirmation also asks for typing nothing extra; password re-entry is the safeguard (US-37).
