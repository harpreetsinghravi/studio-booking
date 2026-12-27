# SCR-07 Set password
**Pattern:** Auth. **Route:** `/set-password#token=…`. **Roles:** customer, teacher, admin (link holder). **Stories:** US-01 (AC-01.3), US-03 (AC-03.2, 03.3), US-06 (AC-06.3..06.7), US-16 (AC-16.1..16.6). Shell: G1 for customers; plain header (studio name only) for staff links, same component.

## Wireframe
```
Set your password            (staff invite: "Welcome. Choose a password to finish setting up your account."; sign-up: "Someone used this address to sign up at Fig Street Pottery. If it was you, choose a password to finish. If not, close this page: nothing happens until a password is set.")
 Email address
 ana@example.com                                 (the account's address, as text)
 New password*       [                ] [Show]   15 to 64 characters. A few unrelated words is fine.
 Confirm password*   [                ]
 (sign-up links only) By setting a password you confirm that you are 18 or older, agree to the Terms of booking and have read the Privacy notice. (links, new tab)
 [ Set password ]
```
The sign-up line is plain text directly before the button, part of the form for screen readers (`aria-describedby` on the button), with no second box to tick (AC-16.1).
## Fields
| Field | Validation |
|---|---|
| Email address (all kinds of link) | None: it isn't sent with the form. It shows whom the password is for, as a label and a line of text. A hidden read-only input (`autocomplete="username"`, `aria-hidden`, never focused) lets a password manager save it with the user name. The address comes from the link check and only for a valid link (`LinkCheckResponse.email`), so every other state on this page shows none: whoever has no working link learns nothing (ADR-004). A long address wraps, is always shown in full, and never widens the page (320 px) |
| New password (`new-password`) | Empty: "Enter a new password"; "Use at least 15 characters" (AC-06.6); "Use 64 characters or fewer"; "That password is too common. Try a few unrelated words." (AC-03.3) |
| Confirm password | Empty: "Enter the password again"; "The passwords don't match" |
## Actions
Set password → customer: "Your password is changed. Your other sessions were signed out." [Sign in]; staff first time: "Your account is ready. You can sign in now." [Sign in] (AC-03.2); sign-up: "Your account is ready. You can sign in with your new password." [Sign in] (AC-16.1); after a sign-up that began on a class page in this browser, Sign in returns to that class (FR-19). Resetting ends all sessions (AC-06.3).
## States
- **Loading:** checking link "Checking your link…".
- **Expired (AC-06.4, AC-01.3):** customer: "This link has expired. Reset links work for 60 minutes." [Ask for a new link] (SCR-06). Sign-up (AC-16.2): "This link has expired. Sign-up links work for 24 hours." [Send a new link] (answers below). Staff invite, first admin included: "This link has expired. Ask the studio owner or the person who runs the system for a new one." (AC-01.3; the link check doesn't say which of the two it is).
- **Used (AC-06.5):** "This link no longer works. It can only be used once. If you've already set your password, sign in." [Ask for a new link] [Go to sign in]. Sign-up (AC-16.4): "Your account is ready. You've already chosen a password." [Sign in], with the link "Forgot your password?".
- **Replaced:** "This link has been replaced. A newer link was sent to you. Use the most recent email." Sign-up (AC-16.3) adds "Can't find it?" and [Send a new link], as an outline button: it isn't the first thing to do, because a new link stops the newer one.
- **Answers to "Send a new link"** (inline status message; the button says "Sending…" meanwhile). None promises an email: over the hourly limit none goes out, and the answer is the same (NFR-12).
  - Accepted: "We've got your request. If a new email arrives at the address the old link went to, open it to choose your password. If nothing arrives in a few minutes, try again in an hour."
  - Staff signed in in this browser (403): "A member of staff is signed in here. Sign out first, then open the link in the email again."
  - Per-connection limit: "Too many requests. Try again in {n} minutes.", as SCR-06.
  - No answer: "We couldn't confirm whether the email was sent. Check your inbox and spam folder before you ask again." Failed or busy: "We couldn't send the link. Try again in a moment."
- **No link in the address** (reloaded, reached with Back, or opened by hand: the token leaves the address at once): "Open the link in your email again. This page only works when it's opened from the link in our email. If you've already chosen a password, sign in (link to SCR-04). Still stuck? Call the studio on (212) 555-0147." Nothing is sent to the server, and it doesn't say "isn't valid": the emailed link may still work.
- **Not valid** (a cut-off link, every link of a deactivated account, and a sign-up link whose unfinished sign-up was deleted or gave way to another account): "This link isn't valid. Open the link in the email again, and check that it's the whole link. If you were signing up, sign up again (link to SCR-03). Still stuck? Call the studio on (212) 555-0147."
- **Link check failed:** "We couldn't check your link. Nothing was changed. Try again in a moment." [Try again].
- **Error:** summary + inline; server: "We couldn't save your password. Nothing was changed. Try again." Shown only when the link is known to be unused.
- **Answer lost** (no answer or a server error after "Set password"): the page checks the link again. Used: "Your password may already be changed. Try signing in. If that doesn't work, ask for a new link." [Sign in] [Ask for a new link]; sign-up and staff links, where it is the first password, say "may already be set"; staff links say "ask the studio owner for a new link" and have no second action. Still unused: the error above. Check fails too: "We couldn't confirm whether your password was saved. Try signing in. If that doesn't work, try again."
## A11y
Show-password toggles for both fields share one button; paste allowed; no composition rules; focus to summary on error.
## Open issues
None.
