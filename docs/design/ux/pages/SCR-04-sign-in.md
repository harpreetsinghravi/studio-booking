# SCR-04 Sign in
**Pattern:** Auth. **Route:** `/sign-in?return=/classes/12`. **Roles:** visitor; customer, teacher and admin accounts all use it. **Stories:** US-02 (AC-02.1..02.6), US-17 (AC-17.1..17.3), US-18 (AC-18.3), US-26 (AC-26.7). Shell: G1.

## Wireframe
```
Sign in
 Email     [                      ]
 Password  [                ] [Show]       Forgot your password?
 [ Sign in ]
 New here? Create an account
 Just signed up? Use the link in our email to choose a password. No email? Ask for a new link (to SCR-06)
```
If reached from a class: note above the form "Sign in to book Wheel throwing basics."

## Components
`app-error-summary`, fields, primary button, text links.
## Fields
| Field | Validation |
|---|---|
| Email (`autocomplete="username"`) | Required: "Enter your email address" |
| Password (`autocomplete="current-password"`) | Required: "Enter your password" |
## Actions
| Label | Result |
|---|---|
| Sign in | Customer: returns to `return` path or `/my/bookings` (AC-17.1). Teacher/admin: `/office/classes` (AC-02.1). Wrong details: "Email or password is incorrect" (generic, AC-02.2, AC-17.2) |
| Forgot your password? | SCR-06 |
| Create an account | SCR-03 |
| Ask for a new link | SCR-06; shown to everyone, so it reveals nothing (AC-16.6, AC-18.3) |
## States
- **Loading:** "Signing in…" disabled button.
- **Lock-out (AC-02.3):** error "Too many failed attempts. Try again after 9:19 AM EST, or reset your password to sign in sooner." (time of unlock, with zone; "reset your password" links to SCR-06; the same for known and unknown addresses). The form and submit stay enabled; the server decides, and a refused attempt shows the current unlock time, because the lock may already have ended in another tab (AC-06.7). No countdown that updates (avoids noisy announcements). The message is the same for everyone, so it reveals nothing.
- **Too many requests:** "Too many attempts from your connection. Try again in a few minutes." If other sign-ins for the same address are still being checked: "We're still checking another sign-in for this address. Try again in a moment."
- **Error:** summary; server down: "We couldn't sign you in right now. Try again in a moment."
- **Return path safety:** `return` must be a same-site relative path, otherwise ignored (open-redirect).
- **Session ended elsewhere/expired:** banner "You were signed out. Sign in again to continue."
## Responsive / A11y
Single column, 480 px max. No placeholder labels; password manager friendly (`autocomplete`); error moves focus to summary; the generic message does not reveal whether the email exists.
## Open issues
None.
