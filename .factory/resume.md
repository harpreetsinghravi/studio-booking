# Where work stopped (2026-12-23, 16:15 New York)

The plan's weekly usage limit stopped two agents; it resets on **Sunday 27 December 2026, 8:00 New York time**. Delete this file once resumed.

## State
- **Increment 2a** is built on `slice-2a/customer-accounts` (not pushed). Review round 1 is open: 19 findings in `.factory/reviews.yaml` (3 major: G-1 doubled space in the lock message, D1 "Check your email", D2 missing images). Code and security review: PASS, 9 minors (`review-2a-code-security.md`). Design review: 2 majors, 7 minors (`review-2a-design.md`).
- **Gate:** first run 159 of 160 browser tests; the failure is G-1. New page images for sign-up and confirm-email are committed but were not looked at yet.
- **QA pass on 2a: unfinished, no report.** Screenshots of the real app are in `reports/screenshots/2a-qa/`, its scripts in `reports/qa-2a-partial/`.
- **Change proposal 2** (`docs/design/change-proposal-2.md`): all six recommendations taken under the owner's standing instruction. The edits are on branch `design/change-proposal-2` as a WIP commit: unfinished, unreviewed, **not approved**. `CR-2.md` exists there.

## Next, in this order
1. Finish change proposal 2 on its branch: dev-plan (one pull request for 2a and 2a-fix, or two), leftovers of the old flow, contract lint, scope file. Then spec-critic and design-critic, then **one approval stop for the owner**: CR-2, A1, A2, X-db-destructive.
2. 2a findings that don't depend on the proposal: G-1, R2, R3, R4, R5, R6 (IPv6 by /64, sign-up limit in ADR-007), R8, R9, D2, D6, D7, D8, D9. By a developer who wrote neither side of 2a.
3. QA pass on 2a: resume or start again on a fresh stack.
4. After the approvals: 2a-fix (password chosen through the emailed link; R1, R7, D1, D3, D4, D5 change or fall away with it). 2b must wait for it, and the site must not go live without it.
