# SCR-07 Set password
**Pattern:** Auth. **Route:** `/set-password#token=…`. **Roles:** customer, teacher, admin (link holder). **Stories:** US-01 (AC-01.3), US-03 (AC-03.2, 03.3), US-06 (AC-06.3..06.7), US-16 (AC-16.1..16.6). Shell: G1 for customers; plain header (studio name only) for staff links, same component.

## Wireframe
```
Set your password            (staff invite and sign-up: "Welcome. Choose a password to finish setting up your account."; sign-up adds "Didn't sign up? Close this page. Nothing happens until a password is set.")
 Email               ana@example.com             (the account's address, read-only)
 New password*       [                ] [Show]   15 to 64 characters. A few unrelated words is fine.
 Confirm password*   [                ]
 (sign-up links only) By setting a password you confirm that you are 18 or older, agree to the Terms of booking and have read the Privacy notice. (links, new tab)
 [ Set password ]
```
The sign-up line is plain text directly before the button, part of the form for screen readers (`aria-describedby` on the button), with no second box to tick (AC-16.1).
## Fields
| Field | Validation |
|---|---|
| Email (`type="text"`, `readonly`, `autocomplete="username"`; all kinds of link) | None: it isn't sent with the form. It shows whom the password is for and lets a password manager save it with the user name. The address comes from the link check and only for a valid link (`LinkCheckResponse.email`), so every other state on this page shows none: whoever has no working link learns nothing (ADR-004). It looks like text, not like a field to fill in, but keeps its label; it never gets the focus by itself. A long address wraps or scrolls inside the field at 320 px and never widens the page |
| New password (`new-password`) | "Use at least 15 characters" (AC-06.6); "Use 64 characters or fewer"; "That password is too common. Try a few unrelated words." (AC-03.3) |
| Confirm | "The passwords don't match" |
## Actions
Set password → customer: "Your password is changed. Your other sessions were signed out." [Sign in]; staff first time and sign-up: "Your account is ready." [Sign in] (AC-03.2, AC-16.1); after a sign-up that began on a class page in this browser, Sign in returns to that class (FR-19). Resetting ends all sessions (AC-06.3).
## States
- **Loading:** checking link "Checking your link…".
- **Expired (AC-06.4, AC-01.3):** customer: "This link has expired. Reset links work for 60 minutes." [Ask for a new link] (SCR-06). Sign-up (AC-16.2): "This link has expired. Sign-up links work for 24 hours." [Send a new link] (result inline as a status message: "We've sent a new link to the address the old one went to. It works for 24 hours."; the same over the hourly limit, NFR-12; only the per-connection limit says "Too many requests. Try again in {n} minutes.", as SCR-06). Staff invite, first admin included: "This link has expired. Ask the studio owner or the person who runs the system for a new one." (AC-01.3; the link check doesn't say which of the two it is).
- **Used (AC-06.5):** "This link no longer works. It can only be used once. If you've already set your password, sign in." [Ask for a new link] [Go to sign in]. Sign-up (AC-16.4): "Your account is ready. You've already chosen a password." [Sign in], with the link "Forgot your password?".
- **Replaced:** "This link has been replaced. A newer link was sent to you. Use the most recent email." Sign-up (AC-16.3) adds [Send a new link].
- **Not valid** (also every link of a deactivated account, and a sign-up link whose unfinished sign-up was deleted or gave way to another account): "This link isn't valid. Check that you opened the whole link from the email. If you were signing up, sign up again (link to SCR-03). Still stuck? Call the studio on (212) 555-0147."
- **Link check failed:** "We couldn't check your link. Nothing was changed. Try again in a moment." [Try again].
- **Error:** summary + inline; server: "We couldn't save your password. Nothing was changed. Try again." Shown only when the link is known to be unused.
- **Answer lost** (no answer or a server error after "Set password"): the page checks the link again. Used: "Your password may already be changed. Try signing in. If that doesn't work, ask for a new link." [Sign in] [Ask for a new link]; staff links say "ask the studio owner for a new link" and have no second action. Still unused: the error above. Check fails too: "We couldn't confirm whether your password was saved. Try signing in. If that doesn't work, try again."
## A11y
Show-password toggles for both fields share one button; paste allowed; no composition rules; focus to summary on error.
## Open issues
None.
