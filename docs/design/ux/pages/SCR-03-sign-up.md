# SCR-03 Sign up
**Pattern:** Auth (centred single column on the brand background; the one place a centred layout is correct). **Route:** `/sign-up`. **Roles:** visitor (signed-in users are redirected). **Stories:** US-15 (AC-15.1..15.5), US-16. Shell: G1 (header without the Sign-in button).

## Wireframe
```
Create an account
You need an account to book. It's free. You'll confirm your email next.
 Name*            [ Eve Novak                 ]
 Email*           [ eve@example.com           ]
 Password*        [ ************** ] [Show]     15 to 64 characters. A phrase works well.
 Phone (optional) [                           ]  Only used if the studio needs to reach you about a class.
 [ ] I'm 18 or older*
 By creating an account you agree to the Terms of booking and have read the Privacy notice. (links)
 [ Create account ]            Already have an account? Sign in
```

## Components
`app-error-summary`, `mat-form-field`s (outline in app; in public skin per tokens), checkbox, password field with a real "Show password" toggle button (`aria-pressed`), primary button.

## Fields
| Field | Type | Required | Validation / message | Help |
|---|---|---|---|---|
| Name | text, `autocomplete="name"` | yes | "Enter your name" (AC-25.2 wording) | |
| Email | `type="email"`, `autocomplete="email"`, `autocapitalize="none"` | yes | "Enter an email address like name@example.com" (AC-15.3); duplicate: "An account with this email already exists. Sign in or reset your password." (AC-15.4; links to SCR-04, SCR-06) | |
| Password | password, `autocomplete="new-password"` | yes | 15 to 64: "Use at least 15 characters" / "Use 64 characters or fewer"; blocklist: "That password is too common. Try a few unrelated words." (NIST 800-63B; paste allowed, no composition rules) | live-region counter not used (noisy) |
| Phone | `type="tel"`, `autocomplete="tel"` | no | "Enter a phone number, for example 555-0142" (AC-15.3) | |
| 18+ | checkbox | yes | "You must be 18 or older to book classes" (AC-15.2) | |

## Actions
| Label | Role | Result |
|---|---|---|
| Create account | visitor | Success: page "Check your email" with "We've sent a link to eve@example.com. It works for 24 hours." [Send the link again] and link to the schedule; user is signed in as Unconfirmed |

## States
- **Loading (submitting):** button text "Creating account…", disabled, `aria-busy`.
- **Empty:** initial form.
- **Error:** summary at top (focus moves to it) + inline; server error: "We couldn't create your account. Nothing was saved. Try again in a moment."; rate limit: "Too many attempts. Try again in 15 minutes."
- **Populated/success:** "Check your email" state.

## Responsive
Single column max 480 px; full width on handset; 44 px fields.
## Accessibility
Labels visible; error summary first in tab order after submit; checkbox label includes the full sentence; Show-password toggle announces state; `autocomplete` tokens satisfy WCAG 1.3.5; no CAPTCHA (3.3.8 Accessible Authentication: no cognitive test).
## Open issues
None.
