# CR-1: Sign-in after a password reset, complete email addresses, and small wording changes

| Field | Value |
|---|---|
| Requested by / date / channel | The factory, from findings while building slices 0 and 1 · 2026-12-22 · change proposal 1 (`docs/design/change-proposal-1.md`). The studio owner decides |
| Classification | Change request (different behaviour). Not a defect, and no new feature: the agreed scope stays the same |
| Description | See "What changes" |

## What changes
| # | Today | After the change |
|---|---|---|
| D2 | After 5 wrong passwords, sign-in for that address is refused for 15 minutes, even for someone who has just set a new password | Setting a new password through the emailed link ends the wait, so the person can sign in at once. Only asking for a link does not end it |
| D3 | An incomplete address such as `name@example` is accepted, and no email ever arrives | A new address needs a dot after the @, as in `name@example.com`. Existing accounts are not affected |
| D4 | The agreed permissions table says a signed-in person can't sign in again. The app allows it, with the right password | The table is corrected to match the app. Nothing changes on screen |

**Acceptance criteria**
| Criterion | Change |
|---|---|
| AC-06.7 (new) | After 5 failed attempts, setting a new password through the reset link lets Ana sign in at once |
| AC-09.1 | A row on the schedule shows "Tue 12 Jan, 6:30 PM EST", without the year. Screen readers still get the year. The app already works this way |
| AC-08.7 | Only the apostrophe in "This time doesn’t exist on ..." changes, to match all other messages |
| AC-04.3 | The message uses the full name, "Mira Chen teaches 1 upcoming class. ...", because two members of staff can share a first name |

## Impact analysis
| Area | Impact |
|---|---|
| Requirements (FR/US/AC added, changed, removed) | Changed: FR-17, the email address field rule, the "sign in" row of the permissions table, AC-04.3, AC-08.7, AC-09.1. Added: AC-06.7 (US-06). Removed: none. Criteria: 188 before, 189 after |
| Design (architecture, data model, API contract, screens) | A small addition to the sign-in protection (ADR-007). The API refuses incomplete new addresses. The locked message on the sign-in page offers a password reset. No database change |
| Plan (slices affected; done slices to reopen) | D4 and the wording: a short fix branch before increment 1b. D3: 1b (staff invitations, first admin), 2a (sign-up), 4b (email change). D2: 2a. Slice 0 is not reopened: the parts of it that change are built and reviewed in these increments |
| Compliance (obligations register, legal pages) | None |
| Hosting/running cost | None: still $0 a month |
| Risk | Low. Lifting the wait needs the single-use link from the person's own mailbox. Someone who caused the wait could notice that it ended early; this is recorded as an accepted risk (architecture.md §9.3) |

## Estimate
In factory sessions, by judgement (not calibrated) ⚠️:

| Work item | O | M | P | Expected |
|---|---|---|---|---|
| D2 | 0.10 | 0.15 | 0.30 | 0.17 |
| D3 | 0.03 | 0.05 | 0.10 | 0.06 |
| D4 | 0.01 | 0.02 | 0.05 | 0.02 |
| **Total** | **0.14** | **0.22** | **0.45** | **0.25** |

The wording changes are part of the document work in change proposal 1, which comes to about 0.7 session in all, this request included. The project goes from about 19.1 to about 19.8 expected sessions, inside the 16–22 accepted at A2.

- **Price impact:** none ($0).
- **Schedule impact:** no milestone moves. Increment 2a grows to about one session and may be split.

## Decision
**Not yet recorded.** The owner records it with `/factory-approve studio-booking CR-1` (approve, approve with notes, or reject), quoting the client's written confirmation. The spec and design edits are ready on the branch `design/change-proposal-1`, so the exact differences can be seen first. They take effect, and code is written, only after CR-1, A1 and A2 are recorded.
