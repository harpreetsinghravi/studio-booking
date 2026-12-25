# ADR-009: Changes to one's own data name the account they are meant for

- **Status:** proposed (change proposal 3; accepted with the next A2)
- **Date:** 2026-12-24
- **Requirements:** FR-27, FR-35, FR-37; AC-18.8, AC-21.4, AC-26.8. Closes OI-I4. Refines `architecture.md` §4.1 and §4.3.

## Context
- All tabs of a browser share one session cookie. If Ben signs in in one tab, a page in another tab that still shows Ana sends its next request as Ben.
- The class page asks who is signed in before it books, but the class is read after that. A switch in between, or during the automatic resend after a refused CSRF token, books for Ben what Ana decided (review 2b, R1). On a slow network that is a matter of seconds.
- No check in the page can close this: only the server sees the request and the session together.

## Decision
- The seven state-changing `/me` operations require the header `X-Account-Id`: the `CurrentUser.id` the page was showing when the button was pressed.
- The server compares it with the session's account in one shared place, before the controller runs, so before anything is read or changed.

| Order | Case | Answer |
|---|---|---|
| 1 | No session | 401, as now |
| 2 | CSRF token missing or wrong; not a customer | 403, as now |
| 3 | Header missing or not a UUID | 400 `bad-request` or `validation` |
| 4 | Another account than the session's | 409 `different-account`: "A different account is signed in, so nothing was changed." |
| 5 | Same account | Goes on; every existing answer is unchanged |

- **It never selects an account.** Services keep taking the customer from the session. Naming Ben in Ana's session is refused, as AC-18.8 asks; there is no way to book for him.
- **It reveals nothing.** The value is not looked up. Every id but the caller's own gets the same answer, existing or not, and the answer contains no id and no name. Case 4 comes before the booking is read, so it doesn't reveal whether a booking id exists either.
- The page passes the id it captured at the press. It must not be filled in from the current sign-in state when the request leaves: it would then always match. The CSRF resend repeats the same request, header included.
- On 409 `different-account` the page asks again who is signed in and shows "A different account is signed in" (SCR-02, SCR-08). It never resends by itself.
- 409, not 412: `updateMyProfile` already answers 412 for a stale version, which the page handles differently.

## Consequences
- Breaking for older clients. The only client is our own page, delivered with the server; a tab left open over an update gets 400 until it is reloaded.
- The generated client requires the header, so a page that forgets it doesn't compile.
- A lost answer: after reading the booking back, the page asks once more who is signed in and drops what it read if that changed. This needs no contract change.
- Not covered: reads (a wrong page is corrected by the next check, nothing is changed), `changePassword` (needs that account's current password), and staff actions, which name the customer but would be recorded under the staff member now signed in. ⚠️ Judgement: acceptable for a small studio; the same header can be added there later.

## Alternatives considered
- **A field in the body:** cancelling and leaving have no body today, and a field with an account in a booking request looks like the "customer" that AC-18.8 forbids.
- **Binding the CSRF token to the account:** no contract change, but it doesn't work here. The page reads the token from a cookie shared by all tabs when it sends, so Ana's page would pick up Ben's token and pass. It would need a token per tab and an end to the automatic resend.
