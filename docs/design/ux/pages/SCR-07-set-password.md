# SCR-07 Set password
**Pattern:** Auth. **Route:** `/set-password?token=…`. **Roles:** customer, teacher, admin (link holder). **Stories:** US-01 (AC-01.3), US-03 (AC-03.2, 03.3), US-06 (AC-06.3..06.6). Shell: G1 for customers; plain header (studio name only) for staff links, same component.

## Wireframe
```
Set your password            (staff invite: "Welcome, Mira. Choose a password to finish setting up your account.")
 New password*       [                ] [Show]   15 to 64 characters. A few unrelated words is fine.
 Confirm password*   [                ]
 [ Set password ]
```
## Fields
| Field | Validation |
|---|---|
| New password (`new-password`) | "Use at least 15 characters" (AC-06.6); "Use 64 characters or fewer"; "That password is too common. Try a few unrelated words." (AC-03.3) |
| Confirm | "The passwords don't match" |
## Actions
Set password → customer: "Your password is changed. Your other sessions were signed out." [Sign in]; staff first time: "Your account is ready." [Sign in] (AC-03.2). Resetting ends all sessions (AC-06.3).
## States
- **Loading:** checking link "Checking your link…".
- **Expired (AC-06.4, AC-01.3):** customer: "This link has expired. Reset links work for 60 minutes." [Ask for a new link] (SCR-06). Staff invite: "This link has expired. Ask the studio owner to send a new one." For the first admin: "Ask the person who runs the system for a new one" (AC-01.3 wording; shown when the account is the first admin).
- **Used (AC-06.5):** "This link no longer works. It can only be used once." [Ask for a new link].
- **Error:** summary + inline; server: "We couldn't save your password. Nothing was changed. Try again."
## A11y
Show-password toggles for both fields share one button; paste allowed; no composition rules; focus to summary on error.
## Open issues
None.
