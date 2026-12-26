# ADR-009: Changes to one's own data name the account they are meant for

- **Status:** proposed (change proposal 3; accepted with the next A2, rejected if D1 is refused)
- **Date:** 2026-12-24
- **Requirements:** FR-26, FR-37; AC-18.8, AC-21.4, AC-26.8. Closes OI-I4. Refines `architecture.md` §4.1 and §4.3.

## Context
- All tabs of a browser share one session cookie. If Ben signs in in one tab, a page in another tab that still shows Ana sends its next request as Ben.
- The class page asks who is signed in before it books, but the class is read after that. A switch in between, or during the automatic resend after a refused CSRF token, books for Ben what Ana decided (review 2b, R1). On a slow network that is a matter of seconds.
- **Exposed:** operations that name no record of the person: booking and joining a waitlist today, later saving the profile and changing the email address (Ben's account would get Ana's data).
- **Not exposed:** cancelling and leaving send the id of Ana's own booking or entry, which Ben's session answers with 404 (AC-21.4, AC-27.3). Closing the account needs that account's password. There the header only makes the answer clear.
- No check in the page can close the gap: only the server sees the request and the session together.

## Decision
The seven state-changing `/me` operations require the header `X-Account-Id`.

**The page's rule**
- It sends the `CurrentUser.id` that the form, list or dialog was **loaded for**, kept together with its data. It never takes the id from the current sign-in state at the press or when the request leaves: that would always match.
- On 409 `different-account` it discards the form, list or dialog and what was typed, asks who is signed in and loads again for that person. Otherwise a second press would send Ben's id with Ana's data and pass; `If-Match` stops that only when the two versions happen to differ.
- It never resends by itself after a 409. The CSRF resend repeats the same request, header included.
- The states are in SCR-02, SCR-08 and SCR-09.

**The server's order, the same for all seven operations**

| Order | Case | Answer |
|---|---|---|
| 1 | No session, or it has ended; CSRF token missing or wrong; not a customer | 401 or 403, as now |
| 2 | Header missing or not a UUID | 400 `bad-request` |
| 3 | Another account than the session's | 409 `different-account`: "A different account is signed in, so nothing was changed." |
| 4 | Same account | Everything else as now: malformed path id, body and field errors (400), `If-Match` (428, 412), 404, 409, 422, 503 |

**How:** a servlet filter in the API security chain, added after Spring Security's `AuthorizationFilter` (`addFilterAfter`), for methods other than GET, HEAD and OPTIONS under `/api/v1/me/`. By then 401 and 403 are settled, and Spring MVC hasn't bound a path id, header or body yet. It reads only the header and the session's account, and answers through the `HandlerExceptionResolver`, as `AccountSessionFilter` already does. A `HandlerInterceptor` would also run before argument binding, but the [Spring Framework reference](https://docs.spring.io/spring-framework/reference/web/webmvc/mvc-servlet/handlermapping-interceptor.html) (accessed 2026-12-24) advises against interceptors as a security layer, because their path matching can differ from the controllers'. The operations still declare the header, so that the runtime document matches the contract.

**What it doesn't do**
- **It never selects an account.** Services keep taking the customer from the session. Naming Ben in Ana's session is refused, as AC-18.8 asks.
- **It reveals nothing.** The value is not looked up. Every id but the caller's own gets the same answer, existing or not, without an id or a name in it. The comparison comes before any booking is read, so it says nothing about booking ids either.

409, not 412: `updateMyProfile` already answers 412 for a stale version, which the page handles differently.

## Consequences
- Breaking for older clients. The only client is our own page, delivered with the server; a tab left open over an update gets 400 until it is reloaded.
- The generated client requires the header, so a page that forgets it doesn't compile. That it is the right id is for tests to show.
- A lost answer: after reading the booking back, the page asks once more who is signed in and drops what it read unless it is still the same person. This needs no contract change.
- Not covered: reads (nothing is changed), `changePassword` (needs that account's current password), and staff actions, which name the customer but would be recorded under the staff member now signed in. ⚠️ Judgement: acceptable for a small studio; the same header can be added there later.

## Alternatives considered
- **A field in the body:** cancelling and leaving have no body today, and a field with an account in a booking request looks like the "customer" that AC-18.8 forbids.
- **Binding the CSRF token to the account:** no contract change, but it doesn't work here. The page reads the token from a cookie shared by all tabs when it sends, so Ana's page would pick up Ben's token and pass. It would need a token per tab and an end to the automatic resend.
