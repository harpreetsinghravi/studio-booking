# SCR-16 Staff profile
**Pattern:** Settings. **Route:** `/office/profile`. **Roles:** teacher, admin (own). **Stories:** US-35 (AC-35.1..35.3). Shell: G2.

## Wireframe
```
Your profile
Signed in as Mira Chen (Teacher), mira@example.com
CHANGE PASSWORD   Current password* [ ]  New password* [ ]  Confirm* [ ]   [ Change password ]
SIGN OUT          Sign out of this device                                 [ Sign out ]
```
## Components
`app-page-header`, settings sections, `mat-form-field`s with show/hide toggle, `app-error-summary`.
## Fields
Current password ("Enter your current password"; wrong: "Your current password is incorrect", AC-35.2), New password (15 to 64: "Use at least 15 characters"; common: "That password is too common. Try a few unrelated words."), Confirm ("The passwords don't match"). Name, email and role are shown as text only; "To change your name, email or role, ask the studio owner." (staff cannot edit these in the current scope).
## Actions
| Label | Result |
|---|---|
| Change password (primary) | "Password changed. Your other sessions were signed out." (AC-35.1) |
| Sign out | ends the session, SCR-04 with "You've been signed out." (AC-02.4) |
## States
Loading: skeleton. Empty: n/a. Error: summary; server "We couldn't change your password. It hasn't been changed. Try again." Populated.
## A11y / Responsive
Single column ≤ 640 px; autocomplete `current-password`/`new-password`; status via `role="status"`; Sign out is a button, not a link.
## Open issues
None.
