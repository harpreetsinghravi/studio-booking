# CR-1: Sign-in after a password reset, complete email addresses, and small wording changes

| Field | Value |
|---|---|
| Requested by / date / channel | The factory, from findings while building slices 0 and 1 · 2026-12-22 · change proposal 1 (`docs/design/change-proposal-1.md`). The studio owner decides |
| Classification | Change request (different behaviour). Not a defect, and no new feature: the agreed scope stays the same |
| Description | See "What changes" |

## What changes
| # | Today | After the change |
|---|---|---|
| D2 | After 5 wrong passwords, sign-in for that address is refused for 15 minutes, even for someone who has just set a new password | Setting a new password through the emailed link ends the wait, so the person can sign in at once. Only asking for a link does not end it. This also covers a staff invitation link |
| D3 | An incomplete address such as `name@example` is accepted, and no email ever arrives | A new address needs a dot after the @, as in `name@example.com`, and no accented or non-Latin letters, because such an address may never be delivered. Existing accounts are not affected |
| D4 | The agreed permissions table says a signed-in person can't sign in again. The app allows it, with the right password | The table is corrected to match the app. Nothing changes on screen: the sign-in page still takes a signed-in person to their own start page |

**Acceptance criteria**
| Criterion | Change |
|---|---|
| AC-06.7 (new) | After 5 failed attempts and asking for a link, Ana is still refused. Once she has set a new password through the link, she can sign in at once |
| AC-02.3 | The 15-minute wait applies unless a password was set through an emailed link since |
| AC-15.3 | The incomplete address in the sign-up example becomes `eve@example`, which the new rule refuses |
| AC-09.1 | A row on the schedule shows "Tue 12 Jan, 6:30 PM EST", without the year. Screen readers still get the year. The app already works this way |
| AC-08.7 | Only the apostrophe in "This time doesn’t exist on ..." changes, to match the app's other messages |
| AC-04.3 | The message uses the full name, "Mira Chen teaches 1 upcoming class. ...", because two members of staff can share a first name |

## Impact analysis
| Area | Impact |
|---|---|
| Requirements (FR/US/AC added, changed, removed) | Changed: FR-17, FR-73 (a wrong address in the configuration invites nobody), the email address field rule, the "sign in" row of the permissions table, AC-02.3, AC-04.3, AC-08.7, AC-09.1, AC-15.3. Added: AC-06.7 (US-06). Removed: none. Criteria: 188 before, 189 after |
| Design (architecture, data model, API contract, screens) | A small addition to the sign-in protection (ADR-007). The API refuses incomplete new addresses. The locked message on the sign-in page offers a password reset, and the page no longer blocks the button while the wait lasts. No database change |
| Plan (slices affected; done slices to reopen) | A short fix branch before increment 1b (1a-fix) holds D4, the wording, D2, and D3 for staff invitations and the first admin. D3 follows for sign-up in 2a and for email change in 4b. AC-06.7 is accepted in 2a, where the D2 tests are repeated with a customer. Slice 0 is not reopened: the parts of it that change are built and reviewed in this branch and these increments |
| Compliance (obligations register, legal pages) | None |
| Hosting/running cost | None: still $0 a month |
| Risk | Low. Lifting the wait needs the single-use link from the person's own mailbox. Someone who caused the wait could notice that it ended early; this is recorded as an accepted risk (architecture.md §9.3). A guesser gets at most a few more tries after a reset, against a new password, and someone can still lock the address again on purpose |

## Estimate
In factory sessions, by judgement (not calibrated) ⚠️:

| Work item | O | M | P | Expected |
|---|---|---|---|---|
| D2 | 0.10 | 0.15 | 0.30 | 0.17 |
| D3 | 0.03 | 0.05 | 0.10 | 0.06 |
| D4 | 0.01 | 0.02 | 0.05 | 0.02 |
| **Total** | **0.14** | **0.22** | **0.45** | **0.25** |

The wording changes are part of the document work in change proposal 1, which comes to about 0.8 session in all (0.4 to 1.5), this request and one review pass (about 0.1) included. Showing prices on the schedule (decision D1) is part of that work and not of this request: the approved page design already asks for it. The project goes from about 19.1 to about 19.9 expected sessions, inside the 16–22 accepted at A2.

- **Price impact:** none ($0).
- **Schedule impact:** no milestone moves. The fix branch takes about 0.5 session plus its review. Increments 1b (about 1.0) and 2a (about 0.87) stay within one session, so no split is needed.

## Decision
**Not yet recorded.** The owner records it with `/factory-approve studio-booking CR-1` (approve, approve with notes, or reject), quoting the client's written confirmation. The spec and design edits are ready on the branch `design/change-proposal-1`, so the exact differences can be seen first. They take effect, and code is written, only after CR-1, A1 and A2 are recorded.
