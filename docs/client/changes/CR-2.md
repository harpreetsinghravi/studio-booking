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
| D1 | At most 5 repeated confirmation emails per address and hour; the first one doesn't count | At most 5 per address and hour, the first one included. Variants such as `ana+1@` and `ana+2@` share one further count of 5, so they can't block `ana@` |
| D1 | As agreed, not built yet: no limit is named for the emails that confirm a new address | The same limits, counted separately from sign-ups |
| D1 | The password page doesn't say which account it is for, and "Forgot password" speaks only to people who already have a password | The password page shows the email address, for a working link only. "Forgot password" also tells people who just signed up that they can get a new link there |
| D1 | An unfinished sign-up blocks its address: a teacher with that address can't be invited, and no customer can change to it | It blocks nobody. The invitation or the confirmed change goes through, and the unfinished sign-up is deleted |
| D1 | Only the box on the sign-up form confirms being 18 or older, whoever fills it in | The person who chooses the password confirms it too, agrees to the terms and confirms having read the privacy notice. The page says so before the button, with both links |
| D1 | After 5 wrong passwords, only a password reset or a staff invitation link ends the 15-minute wait early | Choosing the password through the sign-up link ends it too |
| D1 | As agreed, not built yet: opening the link for a new email address confirms the change | The person presses a button to confirm it |
| D1 | As agreed, not built yet: a pending change of email address survives a new password | Setting or changing the password cancels it |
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
| AC-15.6 (new) | Signing up again with an address that was never confirmed works like the first time; the earlier link stops working. After 5 emails within an hour nothing more is sent until 60 minutes have passed, and the last link keeps working |
| AC-16.5 (new) | A stranger's sign-up gives no access, also when a mail scanner opens the link. Only the password chosen through the link works |
| AC-16.6 (new) | Asking for a password reset before finishing the sign-up brings a new link, valid for 24 hours |
| AC-01.5, AC-03.8 (new) | An unfinished customer sign-up stops neither the first admin nor a staff invitation. If its password was set first, the invitation is refused, as today |
| AC-34.5 (new) | A new password cancels a waiting change of email address |
| AC-34.6 (new) | An unfinished sign-up doesn't stop a customer from changing to that address |
| AC-03.4, AC-34.3 | The account in the example is a confirmed one |
| AC-15.1, AC-15.3, AC-15.4 | No password in the sign-up examples; only a confirmed account blocks an address |
| AC-16.1 to AC-16.4 | A password is chosen through the link, which also confirms being 18 or older and agreeing to the terms; the messages follow |
| AC-18.3, AC-26.7 | Someone who hasn't finished signing up is asked to sign in and shown how to get a new link |
| AC-39.4 | The 7 days until deletion count from the latest sign-up |
| AC-40.2 | The privacy notice says when automatic deletion isn't on yet, and counts the 7 days from the latest sign-up |

## Impact analysis
| Area | Impact |
|---|---|
| Requirements (FR/US/AC added, changed, removed) | Changed: FR-09, FR-11, FR-12, FR-13, FR-14, FR-15, FR-17, FR-20, FR-21, FR-24, FR-25, FR-30, FR-73, FR-76, FR-89, RULE-17, RULE-19, NFR-12, NFR-18, NFR-23, ASSUMPTION-01, 03, 19, 20 and 30, the field rules for the email address and the 18+ confirmation, two rows of the permissions table, and the criteria above. Added: AC-01.5, AC-03.8, AC-15.6, AC-16.5, AC-16.6, AC-34.5, AC-34.6. Removed: none. Criteria: 189 before, 196 after |
| Design (architecture, data model, API contract, screens) | One new threat and four accepted risks (see "Risk"); ADR-004 and ADR-007; one database rule; API version 0.3.0, which breaks older clients (the only client is our own web app). Screens: sign-up, sign-in, confirm email, forgot password, set password, class details, class list. The new pages have not been seen as pictures yet; they are checked on desktop and phone before they are merged |
| Plan (slices affected; done slices to reopen) | The change is built on the branch of increment 2a, before 2a is merged, and both go into one pull request. So the gap never reaches the main version, and nothing is polished that goes away. D2 follows in 2c, the rules about email changes in 4b. The staff invitation and the first admin, built in slice 0, are changed in the same pull request as 2a |
| Compliance (obligations register, legal pages) | No new obligation; five rows name the new rules (L-02, L-09, L-28, L-32, L-34). The privacy notice is checked against the new sign-up. It stays a draft that a lawyer must review before real customers use the site |
| Hosting/running cost | None: still $0 a month |
| Risk | Low. The new sign-up reuses the page and checks that staff invitations already use. Four small risks stay. **(1) A stranger's details.** An account can start with a name and phone number a stranger typed. That can happen to someone who never signed up, and also to someone who did: if a stranger signs up again with the same address, the first link says "replaced", and the newest link belongs to the stranger's details. The person can correct both in My account. **(2) A mistyped address.** If a customer types someone else's address by mistake, the owner of that mailbox gets the link, can set a password, and then sees the name and phone number the customer typed. Going back to correct the address doesn't cancel the first sign-up. The link dies after 24 hours; the holder can ask for a new one until the unfinished account is deleted, 7 days after its latest sign-up. **(3) Blocked emails.** A stranger can use up an address's 5 emails, again every hour. Its owner then gets no new link for up to an hour at a time, but the last link sent works for its 24 hours. **(4) Addresses with a "+".** Someone who signs up with an address like `ana+pottery@` can be kept out this way without a working link, for as long as the stranger goes on; the plain address still works. The database change deletes only the passwords of unconfirmed test accounts and needs the approval X-db-destructive |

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
| Invitations take over an unfinished sign-up's address; the 18+ line | 0.08 | 0.12 | 0.28 | 0.14 |
| Email change takes over such an address | 0.02 | 0.03 | 0.07 | 0.04 |
| After the design critic: two email counts, the address on the password page, pictures of every new state, the limit for address changes | 0.03 | 0.06 | 0.14 | 0.07 |
| **Total** | **0.60** | **1.06** | **2.19** | **1.17** |

The project goes from about 19.9 to about 21.1 expected sessions, inside the 16–22 accepted at A2.

- **Price impact:** none ($0).
- **Schedule impact:** no milestone moves. Increment 2a is merged later than planned, because it waits for this decision.

## Decision
**Not yet recorded.** The owner records it with `/factory-approve studio-booking CR-2` (approve, approve with notes, or reject), quoting the client's written confirmation. The spec and design edits are ready on the branch `design/change-proposal-2`, so the exact differences can be seen first. They take effect, and code is written, only after CR-2, A1, A2 and X-db-destructive are recorded.
