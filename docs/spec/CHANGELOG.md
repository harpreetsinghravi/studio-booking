# Changes to the approved specification

## CR-1, 2026-12-23 (awaiting approval; A1 of 2026-12-21 before it)
Reasons and options: `docs/design/change-proposal-1.md`. Change request: `docs/client/changes/CR-1.md`.

| Id | Change | Built in |
|---|---|---|
| FR-17 | A password set through a valid emailed link ends the 15-minute refusal; asking for a link doesn't; letter case ignored | 1a-fix |
| FR-73 | A configured first-admin address that fails the field rules invites nobody and is logged without the address | 1a-fix |
| Email address rule | A stored address needs a domain with a dot and at least 2 characters after it, and only ASCII characters | 1a-fix (staff, first admin), 2a (sign-up), 4b (email change) |
| Permissions: Session × sign in | Allowed while signed in; it replaces the session | as built |
| AC-06.7 | New: refused until the link is used, then signed in at once | 1a-fix (staff); accepted in 2a with a customer |
| AC-02.3 | Applies unless a password was set through an emailed link since | 1a-fix |
| AC-04.3, RULE-20 | The message uses the full name | 1a-fix |
| AC-08.7 | Typographic apostrophe; the same for every quoted message | 1a-fix |
| AC-09.1 | The visible row has no year; the announced date has | as built |
| AC-15.3 | The incomplete address in the example is `eve@example` | 2a |
