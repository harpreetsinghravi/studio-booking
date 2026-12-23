# SCR-05 Confirm email
**Pattern:** Auth (result page). **Route:** `/confirm-email#token=…`. **Roles:** link holder (visitor or customer). **Stories:** US-16 (AC-16.1..16.4), US-18 (AC-18.3), US-26 (AC-26.7), US-34 (email change). Shell: G1.

## Wireframe
```
[status icon-less heading]  Your email is confirmed
You can now book classes.   [ See the schedule ]
```
Each outcome is one headline + one sentence + one action.

## Outcomes
| Outcome | Heading | Body | Action |
|---|---|---|---|
| Confirmed (AC-16.1) | "Your email is confirmed" | "You can now book classes and join waitlists." | [See the schedule] (primary); if arriving from a class, [Back to Wheel throwing basics] |
| Expired (AC-16.2) | "This link has expired" | "Confirmation links work for 24 hours." | [Send a new link] (if signed in) else [Sign in to get a new link] |
| Superseded (AC-16.3) | "This link no longer works" | "You asked for a newer link. Use the latest email we sent." | [Send a new link] |
| Already confirmed (AC-16.4) | "Your email is already confirmed" | "Nothing more to do." | [See the schedule] |
| Email changed (US-34) | "Your new email address is confirmed" | "Sign in with ana.ruiz@example.com from now on." | [Go to my account] |
| Invalid | "We can't use this link" | "It may be incomplete. Copy the whole link from the email, or ask for a new one." | [Send a new link] |
## Send a new link
Result inline: "We've sent a new link to eve@example.com. It works for 24 hours." (`role="status"`). More than 5 requests for one address in an hour get the same confirmation and send no email (NFR-12). Only the per-connection limit shows a message: "Too many requests. Try again in {n} minutes.", with the server's wait or 15 if it gives none (as SCR-06).
## States
Loading: "Checking your link…" (`aria-busy`); error (network): "We couldn't check your link. Try again." [Try again]. Heading is the `h1`; focus goes to it.
## Responsive / A11y
Centred card ≤ 560 px; outcome is stated in text only (no colour/icon dependence); outcome heading unique per state for the page title.
## Open issues
None.
