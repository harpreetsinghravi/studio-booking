# SCR-06 Forgot password
**Pattern:** Auth. **Route:** `/forgot-password`. **Roles:** visitor. **Stories:** US-06 (AC-06.1, AC-06.2), US-16 (AC-16.6). Shell: G1.

## Wireframe
```
Reset your password
Enter the email address you signed up with. We'll send you a link.
 Email address [                ]
 [ Send the link ]        Back to sign in
 Just signed up? Enter your address and we'll send a new link to choose your password.
```
The page names no period: a reset link works for 60 minutes, a new sign-up link for 24 hours, and saying which one goes out would tell something about the address.
The "Just signed up?" line is always there, for everyone, so it reveals nothing about an address (change proposal 2).
## Fields
Email address (text with `inputmode="email"`, `autocomplete="email"`, as built), required: "Enter your email address".
## Actions
| Label | Result |
|---|---|
| Send the link | Always the same result (AC-06.1/06.2; someone who hasn't finished signing up gets a new sign-up link instead, AC-16.6, and the page doesn't say so): panel "If an account exists for this address, we've sent a link" with "The email says how long it works. Check your spam folder if it doesn't arrive.", then "Still nothing? Check the address and try again, or call the studio on (212) 555-0147." ("try again" returns to the form with the address kept) and [Back to sign in]. Staff accounts use the same screen. Rate limit message (per connection only): "Too many requests. Try again in {n} minutes.", with the server's wait or 15 if it gives none. More than 5 requests for one address in an hour get the normal confirmation and send no email (FR-20, NFR-12). |
## States
Loading: "Sending…". Error (server): "We couldn't send the link. Try again in a moment." Populated/confirmation as above (`role="status"`, focus to the message).
## A11y
Same message regardless of account existence, including timing (server-side). Label visible. No colour-only state.
## Open issues
None.
