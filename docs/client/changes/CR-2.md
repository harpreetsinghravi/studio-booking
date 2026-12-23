# CR-2: Choosing the password after the email link, and small corrections

| Field | Value |
|---|---|
| Requested by / date / channel | The factory, from findings while building increment 2a · 2026-12-23 · change proposal 2 (`docs/design/change-proposal-2.md`). The studio owner decides |
| Classification | Change request (different behaviour). It closes a security gap in the approved design, not a defect in the app, which does what the design says. No new feature: the agreed scope stays the same |
| Description | See "What changes" |

**The gap.** A stranger can sign up with a customer's email address and a password the stranger picks. If the customer then opens the link in the email, the account becomes active with the stranger's password. No real person is at risk today: the app runs only on the owner's Mac, with test data.

## What changes
| # | Today | After the change |
|---|---|---|
| D1 | The sign-up form asks for a password. Opening the emailed link activates the account | The form asks for no password. The link opens a page where the person chooses one, then signs in. Opening the link alone changes nothing |
| D1 | Someone who hasn't opened the link can sign in and sees a reminder on every page | They can't sign in yet. The sign-in page tells everyone how to finish a sign-up or get a new link |
| D1 | An address that signed up but was never confirmed can't sign up again, and gets no reset link | It can do both, and gets a new link each time |
| D1 | At most 5 repeated confirmation emails per address and hour; the first one doesn't count | At most 5 per mailbox and hour, the first one included. `ana+1@` and `ana+2@` count as one mailbox |
| D1 | A pending change of email address survives a new password | Setting or changing the password cancels it |
| D3 | The documents say a person checks the site with VoiceOver | They say what is really done: a tool runs the screen reader NVDA. Not done: VoiceOver, or a check by someone who uses a screen reader |
| D4 | The privacy notice must state when data is deleted, although the deletion isn't built yet | It also says that automatic deletion isn't on yet and starts before the site opens to real customers. The page already says so |

**Listed for the record; no agreed requirement changes**
| # | Point | Answer |
|---|---|---|
| D2 | The staff class list was drawn with search, two filters, sorting and prices | Staff get a teacher filter and prices. **They don't get the search, the status filter and the sorting** that the approved picture showed |
| D5 | Home page: "Small groups of up to eight at the wheel" | "Small groups at the wheel", because a class can have up to 30 seats. Each class shows its own number |
| D6 | Three things already built | Two tabs in the class list ("Upcoming", "Last 30 days"); the pages "Visit" and "Booking rules"; signing up doesn't sign you in |

**Acceptance criteria**
| Criterion | Change |
|---|---|
| AC-15.6 (new) | Signing up again with an address that was never confirmed works like the first time; the earlier link stops working |
| AC-16.5 (new) | A stranger's sign-up gives no access, also when a mail scanner opens the link. Only the password chosen through the link works |
| AC-16.6 (new) | Asking for a password reset before finishing the sign-up brings a new link, valid for 24 hours |
| AC-15.1, AC-15.3, AC-15.4 | No password in the sign-up examples; only a confirmed account blocks an address |
| AC-16.1 to AC-16.4 | A password is chosen through the link; the messages follow |
| AC-18.3, AC-26.7 | Someone who hasn't finished signing up is asked to sign in and shown how to get a new link |
| AC-39.4 | The 7 days until deletion count from the latest sign-up |
| AC-40.2 | The privacy notice says when automatic deletion isn't on yet |

## Impact analysis
| Area | Impact |
|---|---|
| Requirements (FR/US/AC added, changed, removed) | Changed: FR-09, FR-11, FR-12, FR-14, FR-15, FR-17, FR-20, FR-21, FR-25, FR-30, FR-89, RULE-17, RULE-19, NFR-12, NFR-18, ASSUMPTION-03, 19, 20 and 30, two rows of the permissions table, and the criteria above. Added: AC-15.6, AC-16.5, AC-16.6. Removed: none. Criteria: 189 before, 192 after |
| Design (architecture, data model, API contract, screens) | One new threat and two accepted risks; ADR-004 and ADR-007; one database rule; API version 0.3.0, which breaks older clients (the only client is our own web app). Screens: sign-up, sign-in, confirm email, forgot password, set password, class details, class list |
| Plan (slices affected; done slices to reopen) | The change is built on the branch of increment 2a, before 2a is merged, and both go into one pull request. So the gap never reaches the main version, and nothing is polished that goes away. D2 follows in 2c, the rule about email changes in 4b. No finished slice is reopened |
| Compliance (obligations register, legal pages) | No new obligation; two rows name the new rules (L-32, L-34). The privacy notice is checked against the new sign-up. It stays a draft that a lawyer must review before real customers use the site |
| Hosting/running cost | None: still $0 a month |
| Risk | Low. The new sign-up reuses the page and checks that staff invitations already use. Two small risks stay: someone who finishes a sign-up they didn't ask for may find the name and phone number a stranger typed, and can correct them; and a stranger can use up a mailbox's 5 emails, so its owner may wait up to an hour for a new link. The database change deletes only the passwords of unconfirmed test accounts and needs the approval X-db-destructive |

## Estimate
In factory sessions, by judgement (not calibrated) ⚠️:

| Work item | O | M | P | Expected |
|---|---|---|---|---|
| Documents for D1 to D6, contract check, critics | 0.10 | 0.15 | 0.30 | 0.17 |
| D1 | 0.25 | 0.45 | 0.85 | 0.48 |
| D2 | 0.05 | 0.10 | 0.25 | 0.12 |
| D4, removing the note later | 0.01 | 0.02 | 0.05 | 0.02 |
| D5 | 0.01 | 0.03 | 0.05 | 0.03 |
| One review pass | 0.05 | 0.10 | 0.20 | 0.11 |
| **Total** | **0.47** | **0.85** | **1.70** | **0.93** |

The project goes from about 19.9 to about 20.8 expected sessions, inside the 16–22 accepted at A2.

- **Price impact:** none ($0).
- **Schedule impact:** no milestone moves. Increment 2a is merged later than planned, because it waits for this decision.

## Decision
**Not yet recorded.** The owner records it with `/factory-approve studio-booking CR-2` (approve, approve with notes, or reject), quoting the client's written confirmation. The spec and design edits are ready on the branch `design/change-proposal-2`, so the exact differences can be seen first. They take effect, and code is written, only after CR-2, A1, A2 and X-db-destructive are recorded.
