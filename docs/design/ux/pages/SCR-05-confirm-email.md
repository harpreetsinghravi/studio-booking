# SCR-05 Confirm a new email address
**Pattern:** Auth. **Route:** `/confirm-email#token=…`. **Roles:** link holder. **Stories:** US-34 (AC-34.2, 34.5, 34.6). Shell: G1. Built in 4b. Sign-up links open SCR-07 (CR-2).

## Before
Heading "Confirm your new email address", text "You'll sign in with this address from now on." and the button [Confirm this address]. Loading the page only checks the link and changes nothing: mail scanners open links too.
## Outcomes
| Outcome | Heading | Body | Action |
|---|---|---|---|
| Email changed | "Your new email address is confirmed" | "Sign in with it from now on." | [Go to my account], or [Sign in] |
| Expired | "This link has expired" | "Confirmation links work for 24 hours. Your old address still works." | [Go to my account], or [Sign in] |
| Used, replaced or cancelled | "This link no longer works" | "If you asked for a newer link, use the latest email." | [Go to my account], or [Sign in] |
| Taken meanwhile (AC-34.6) | "This email address is already in use" | "Another account was confirmed with it first. Your old address still works." | [Go to my account], or [Sign in] |
| Invalid | "We can't use this link" | "It may be incomplete. Open the link in the email again." | [Go to my account], or [Sign in] |
## States
Loading: "Checking your link…" (`aria-busy`); error (network): "We couldn't check your link. Try again." [Try again]. Heading is the `h1`; focus goes to it.
## Responsive / A11y
Centred card ≤ 560 px; the outcome is stated in text only; the heading is unique per state for the page title.
## Open issues
None.
