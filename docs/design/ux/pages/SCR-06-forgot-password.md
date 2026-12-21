# SCR-06 Forgot password
**Pattern:** Auth. **Route:** `/forgot-password`. **Roles:** visitor. **Stories:** US-06 (AC-06.1, AC-06.2). Shell: G1.

## Wireframe
```
Reset your password
Enter the email address you signed up with. We'll send a link that works for 60 minutes.
 Email [                        ]
 [ Send the link ]        Back to sign in
```
## Fields
Email (`type="email"`, `autocomplete="email"`), required: "Enter your email address".
## Actions
| Label | Result |
|---|---|
| Send the link | Always the same result (AC-06.1/06.2): panel "If an account exists for this address, we've sent a link" with "It works for 60 minutes. Check your spam folder if it doesn't arrive." and [Back to sign in]. Staff accounts use the same screen. Rate limit message: "Too many requests. Try again in 15 minutes." |
## States
Loading: "Sending…". Error (server): "We couldn't send the link. Try again in a moment." Populated/confirmation as above (`role="status"`, focus to the message).
## A11y
Same message regardless of account existence, including timing (server-side). Label visible. No colour-only state.
## Open issues
None.
