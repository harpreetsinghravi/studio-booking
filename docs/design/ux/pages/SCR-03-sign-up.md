# SCR-03 Sign up
**Pattern:** Auth (centred single column on the brand background; the one place a centred layout is correct). **Route:** `/sign-up`. **Roles:** visitor (signed-in users are redirected). **Stories:** US-15 (AC-15.1..15.6). Shell: G1 (header without the Sign-in button).

## Wireframe
```
Create an account
You need an account to book. It's free. We'll email you a link to choose your password.
 Name*            [ Eve Novak                 ]
 Email*           [ eve@example.com           ]
 Phone (optional) [                           ]  Only used if the studio needs to reach you about a class.
 [ ] I'm 18 or older*
 By creating an account you agree to the Terms of booking and have read the Privacy notice. (links)
 [ Create account ]            Already have an account? Sign in
```

## Components
`app-error-summary`, `mat-form-field`s (outline in app; in public skin per tokens), checkbox, primary button. The terms and privacy links open in a new tab and say so (as built).

## Fields
| Field | Type | Required | Validation / message | Help |
|---|---|---|---|---|
| Name | text, `autocomplete="name"` | yes | "Enter your name" (AC-25.2 wording) | |
| Email | text with `inputmode="email"`, `autocomplete="email"` (as built), `autocapitalize="none"` | yes | "Enter an email address like name@example.com" (AC-15.3); duplicate: "An account with this email already exists. Sign in or reset your password." (AC-15.4; links to SCR-04, SCR-06) | |
| Phone | `type="tel"`, `autocomplete="tel"` | no | "Enter a phone number, for example 555-0142" (AC-15.3) | |
| 18+ | checkbox | yes | "You must be 18 or older to book classes" (AC-15.2) | "Our classes are for adults." |

## Actions
| Label | Role | Result |
|---|---|---|
| Create account | visitor | Success: page "Check your email" with "We've sent a link to eve@example.com. Open it to choose your password. It works for 24 hours. Nothing arrived? Check your spam folder." [Send it again] (outline; repeats the sign-up; "If nothing arrives in a few minutes, try again in an hour.", status message), the link "Wrong address? Go back and correct it" (the form with the entries kept) and a link to the schedule. No filled button: the next step is in the inbox. **The person is not signed in** (dev-plan OI-5). The page is the same for a new and for an unconfirmed address (AC-15.6) |

## States
- **Loading (submitting):** button text "Creating account…", disabled, `aria-busy`.
- **Empty:** initial form.
- **Error:** summary at top (focus moves to it) + inline; server error: "We couldn't create your account. Nothing was saved. Try again in a moment."; rate limit: "Too many attempts. Try again in 15 minutes."
- **Populated/success:** "Check your email" state.

## Responsive
Single column max 480 px; full width on handset; 44 px fields.
## Accessibility
Labels visible; error summary first in tab order after submit; checkbox label includes the full sentence; `autocomplete` tokens satisfy WCAG 1.3.5; no CAPTCHA (3.3.8 Accessible Authentication: no cognitive test).
## Open issues
None. Settled (change proposal 2): the 18+ box stays, although SCR-07 confirms the age again. It turns a minor away before a name and address are stored (AC-15.2, L-02); SCR-07 covers the case that someone else filled in this form.
