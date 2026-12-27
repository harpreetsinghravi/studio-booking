# SCR-17 System pages
**Pattern:** System (centred, short). **Roles:** all. **Stories:** US-02 (AC-02.5, 02.6), US-10 (AC-10.3), US-20 (AC-20.4); FR-35 (other people's records look like not found); C-21 copy.

| Page | When | Heading | Body | Action |
|---|---|---|---|---|
| Not found (404) | unknown URL, unknown class, **another person's booking or account** | "We can't find that page" | "The link may be old or mistyped. Classes that have finished are removed from the schedule." | public: [See the schedule]; staff: [Back to classes] |
| Class not found | `/classes/:id` unknown | "Class not found" | "That class may have been removed, or the link is wrong." | [See the schedule] (AC-10.3) |
| Access refused (403) | customer on `/office/*`; teacher on staff accounts | "You don't have access to this page" | "This page is for studio staff." (staff on admin page: "This page is for the studio owner.") | [Back to {home}] by role; no data rendered (AC-02.5) |
| Sign-in required | visitor on `/my/*` or `/office/*` | redirect to SCR-04 with "Sign in to continue." | | AC-02.6 |
| Signed out | session ended or expired | "You've been signed out" | "For your security we signed you out. Sign in again to carry on where you left off." | [Sign in] (returns to the page) |
| Signed out during an action (from 2c-fix) | the session ended while a booking, joining, leaving or a cancellation was under way | "You've been signed out" | "For your security we signed you out. Sign in to see whether it went through." It never says that nothing was done: after a lost answer that could be wrong | [Sign in] (returns to the page, which shows the real state) |
| Generic error (500) | unexpected failure | "Something went wrong on our side" | "Nothing you did caused this, and your bookings haven't changed. Try again, or call the studio on (212) 555-0147." | [Try again] primary, [See the schedule] |
| Offline/connection | fetch fails | "You're offline" | "We can't reach the studio's system. Check your connection and try again." | [Try again] |
| Maintenance | planned downtime | "Back soon" | "We're updating the booking system. To book or cancel now, call (212) 555-0147." | none |

## Wireframe
```
[shell]
We can't find that page            (h1, focus target)
The link may be old or mistyped.
[ See the schedule ]
```
## States
Static; no loading or empty. Error pages themselves must work if the API is down (no data fetches). HTTP status codes accompany each.
## A11y
Unique `title` per page ("Page not found | Fig Street Pottery"); `h1` receives focus; plain text status; phone number is a `tel:` link.
## Open issues
None.
