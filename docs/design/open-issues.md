# Design open issues

Carried into the build from the A2 design review (`.factory/reports/design-critic-A2.md`). The prototypes are frozen at A2; each item is fixed in the Angular build in the slice named, and checked by the slice's design/a11y review.

| ID | Source | Issue | Fix in the build | Slice |
|---|---|---|---|---|
| DI-01 | critic r1 #16 | Office class-form prototype shows editing a class that already started (contradicts AC-12.4) | Build follows AC-12.4: no edit after start (spec is correct; prototype sample only) | 1b |
| DI-02 | critic r1 | Header "Sign in" label sits at the top of its box | Centre button labels (inline-flex, align-items:center) | 1a |
| DI-03 | critic r1 new (C only, major) | Direction C: seat number only inside the aria-hidden ring (WCAG 1.3.1) | If C is chosen: number in visible/SR text; blocker for slice 1 review | 1a |
| DI-04 | critic r1 new | Back office has no Sign out in toolbar/drawer (navigation.md:43) | Add Sign out to the office toolbar and mobile drawer | 0b |
| DI-05 | critic r1 new | Direction B display type (Archivo 800, tight tracking) swallows word spaces | If B is chosen: loosen word-spacing in the display style | 1a |
| DI-06 | critic r1 new | Office roster desktop: disabled actions and reason line misaligned with header | Align with page header | 2c |
| DI-07 | critic r1 new | Class page jump link "Book a seat: 3 left, $45" duplicates the real button's words | Label "Seats and booking: 3 left, $45" | 1a |
| DI-08 | critic r1 new | Account menu must close on outside click and focus loss (prototype nav.js doesn't) | Implement in the Angular menu (Material menu does this) | 2a |
| DI-09 | critic r1 new | Footer phone number breaks at the hyphen | `white-space: nowrap` on phone numbers | 1a |
| DI-10 | critic r1 #18 | A and C share a serif + italic-accent hero; C reuses A's row layout | Only if C or a hybrid is chosen: give the hero the signature motif | 1a |
| DI-11 | architect P7 | Emailed-link tokens in the URL fragment (`#token=`), routes under `/office/*`, `?return=` | Already in navigation.md and architecture.md; check in review | 0a |
| DI-12 | architect P7 | Expired staff invite: no "Send a new link"; deactivate and re-invite | No new story; user guide explains it | 0b |

## For the next contract change (recorded 2026-12-22, increment 0a fix round)

The contract is frozen at A2; settle these when it is next changed.

**Change proposal 1 (2026-12-22):** an item marked "in change proposal 1, awaiting re-approval" is settled by the edits on the branch `design/change-proposal-1`. They take effect when CR-1, A1 and A2 are recorded; code still to be written is placed in dev-plan.md.

**Change proposal 2 (2026-12-23):** an item marked "in change proposal 2, awaiting approval" is settled by the edits on the branch `design/change-proposal-2`. They take effect when CR-2, A1 and A2 are recorded (the database change also needs X-db-destructive). The open findings of the 2a review are sorted in dev-plan.md §6, "2a-fix".

| ID | Source | Issue | Proposed change |
|---|---|---|---|
| OI-C1 | ADR-007 reservation | `login` 429 is described as per-IP limits only; it is also answered (`Retry-After: 1`) when a sign-in waits 10 s for one of the address's five places | Extend the description of the 429 response. **Approved with change proposal 1 (2026-12-23)** (K1) |
| OI-C2 | QA F-10 | `x@b` and `x@localhost` are accepted: `format: email` and the SRS "valid email syntax" allow a domain without a dot | Decide whether a dotted domain is required; if so, say so in the `Email` schema and the SRS. **Approved with change proposal 1 (2026-12-23)** (D3: yes, for new addresses, ASCII only; code in 1a-fix, 2a, 4b). **Built for staff and the first admin in 1a-fix** (sign-up 2a, email change 4b) | **Invite dialog holds to it since 1a-fix.**
| OI-C3 | Backend m-8 | `login` lists `x-roles: [VISITOR]`, but a signed-in caller can sign in again (200). `AuthorizationNegativeIT` excludes `login` for this reason | Add the signed-in roles to `x-roles`, or decide that signed-in callers are refused. **Approved with change proposal 1 (2026-12-23)** (D4: allowed; test in 1a-fix). **Done in 1a-fix** (contract; test `AuthApiIT`) |
| OI-C4 | Design m10 | SCR-07 shows "Welcome, Mira." but the link check returns no name before sign-in | Return the name with a valid staff link, or drop the name from SCR-07. **Approved with change proposal 1 (2026-12-23)** (K5: name dropped) |
| OI-C5 | Design D2-N6 | SCR-07 words expired staff and first-admin links differently; the API cannot tell them apart, so the build shows one merged sentence | Add the distinction to the link check, or adopt the merged wording in SCR-07. **Approved with change proposal 1 (2026-12-23)** (K5: merged wording) |
| OI-C6 | Design m13 | SCR-15 shows "link expires {date, time}" for invited staff; `StaffAccount` has no expiry field | Add the expiry to `StaffAccount`, or remove it from SCR-15. **Approved with change proposal 1 (2026-12-23)** (K7: removed) |
| OI-C13 | Review 0b R-1 | A role change or deactivation that waits more than 3 s for an account row answers 500: ADR-001 §3 says 503 `busy`, but the contract lists no 503 for `changeStaffRole` or `deactivateStaff` (the same applies to `inviteStaff`, `login` and `setPasswordWithLink`, which also lock or update an account row) | Add the 503 `Busy` response (with a wording that isn't about classes) to these operations and map the lock failure to it, with `TransactionRetry` (slice 2b). **Approved with change proposal 1 (2026-12-23)** (K2: answered without a retry; code in 1a-fix, then 2a, 3c, 4a, 4b). **Built in 1a-fix** for these six operations; later operations with their increments |
| OI-C14 | QA 0b | `changeStaffRole` on an Invited or Deactivated account answers 422 `role-change-not-allowed` (SCR-15 offers no such action); the contract names only `last-admin` | Describe the refusal on the operation. **Approved with change proposal 1 (2026-12-23)** (K3). **Done in 1a-fix** (contract; behaviour as built since 0b) |
| OI-C15 | Cross-browser run 0b (XB-1) | architecture.md describes CSRF as Spring's `csrf.spa()` preset; since c409631 only `GET /auth/csrf` issues the cookie, because the preset set one on every response and parallel first requests got different tokens | Update the sentence when architecture.md is next changed. **Approved with change proposal 1 (2026-12-23)** (K4) |

## Follow-ups in the build

| ID | Source | Issue | Fix in the build | Slice |
|---|---|---|---|---|
| OI-B1 | SpotBugs | `backend/spotbugs-exclude.xml` excludes `UWF_UNWRITTEN_FIELD` for `Account.deactivatedAt` because nothing in Java writes it yet | Remove the exclusion when deactivation writes the field, and check SpotBugs passes | 0b (done in 0b) |
| OI-B2 | QA F-05, code review | A session changed in another tab is noticed only when a call is refused | Re-read the session when the tab regains focus | 2a/2b |
| OI-B3 | QA Q3-N05 (F-38) | Long set-password heading words overflow at 320 px with 200% text | Let headings wrap inside words when they must (`overflow-wrap`) | 0b (done in 0b) |
| OI-B4 | Product owner, NFR-18 | No person has checked the app with a screen reader | Owner's decision (2026-12-23, factory ADR-014): no person does this. A tool drives a real screen reader: NVDA with Chromium on a hosted Windows machine (`screen-reader/`, run on every pull request that changes the pages). VoiceOver was tried three times and never ran: no hosted Mac was free. The wording of NFR-18, SRS and architecture §10 follows: **in change proposal 2, awaiting approval** (D3). Known limits: no VoiceOver, no screen reader user | before M3 |
| OI-B5 | Product owner | Reviews ran in Chromium only | Nightly run covers Firefox, WebKit and the mobile project; run it by hand once per slice until then | slice 0 |
| OI-B6 | Product owner | AC-01.2 and AC-01.4 restarts are simulated in integration tests | Restart the real stack once with an Active admin | 0b (done in 0b) |
| OI-B7 | Backend 0b | A password reset does not lift a 15-minute sign-in lock (FR-17 as written) | Owner to decide whether a completed reset should lift it; no change until then. **Approved with change proposal 1 (2026-12-23)** (D2: yes; code in 1a-fix, AC-06.7 accepted with a customer in 2a). **Built in 1a-fix**; AC-06.7 with a customer stays in 2a **Sign-in page built in 1a-fix** (form and submit stay enabled during a lock; the message offers the reset). | 1a-fix, 2a |
| OI-B8 | Backend 0b | Creating or editing a class must lock the teacher's account row, or it can race a deactivation (FR-78) | Take the lock in the class write transaction, with a concurrency test | 1a |
| OI-B9 | Review 0b R-5 | The NFR-28 purge (outbox rows deleted 30 days after they finish) is not built yet. Deactivation removes the address's PENDING rows; SENT and FAILED rows still hold it until the purge | `daily-run` job, slice 4b (dev-plan §"4b: retention daily run") | 4b |
| OI-B10 | Gate 0b | Intermittent axe failure: `link-name` on the office navigation's Overview link (3 full gate runs on 2026-12-22, Chromium and WebKit). Cause: the reduced-motion rule gave every element a 0.01 ms transition, so when the drawer became visible the change spread one nested level per frame, and a scan in between saw the link without its label | Transitions are 0s under reduced motion; E2E test in `system-pages.spec.ts` (done in 0b) | 0b |
| OI-B11 | QA 0b | Not seen on screen: a stale staff page, or an open invite dialog, after another admin removes the person's access (the server refusals are integration-tested) | E2E: two browser contexts, one admin removed while the other's page and dialog are open | 1a |
| OI-B12 | Product owner 0b | The staff list has no help text for an expired invitation ("deactivate this account and invite again", DI-12) | Add it to Invited rows, copy from the ux-designer. **Approved with change proposal 1 (2026-12-23)** (K7: text as built) | 1a |
| OI-B13 | Product owner 0b | Password reset is proven with staff accounts only; customers don't exist yet | Repeat AC-06.1 to AC-06.6 with a customer account | 2a |
| OI-B14 | Product owner 0b | The matrix shows AC-04.1 and AC-02.5 as passed, but they are only partly tested (past classes; carried criteria) | Add the missing tests with the carried criteria | 1a, 1b |
| OI-B15 | Review 0b, cross-browser | A CSRF cookie could be planted by a sibling subdomain (unsigned double-submit cookie; sign-in clears it) | Consider a `__Host-` cookie name when the production host is known | A4 |
| OI-B16 | Review 0b, cross-browser | Tapping "Show passwords" may close the iOS keyboard, as focus leaves the field | No physical phone is tried (factory ADR-014): stays a known limit; revisit if a hosted device service is ever paid for | known limit |
| OI-B17 | Template review T-9 | nginx overwrites `X-Forwarded-Proto` with its own scheme, so behind a TLS edge the XSRF cookie would be issued without `Secure` | Set `Secure` on the CSRF cookie from the same setting as the session cookie, with a test behind an edge | A4 |
| OI-B18 | QA E-10; QA 2c, Q4 (was OI-J2) | Malformed addresses such as `/classes/%00` get nginx's bare 400 page (no language, not the studio's look) | No link leads there. A static 400 page as for 404, with the next change to the nginx files | A4 |
| OI-B19 | Product owner 1a | The refusal dialog names the person in full ("Mira Chen teaches 1 upcoming class"), AC-04.3 says "Mira teaches ..." | Keep the full name (two people can share a first name); adjust the AC's wording with change proposal 1. **Approved with change proposal 1 (2026-12-23)**. The server's own message still uses the first name. **Server message uses the full name since 1a-fix** | 1a-fix |
| OI-B20 | Product owner 1a | Two classes with the same time, title and teacher, or overlapping classes of one teacher, are allowed; no requirement forbids them | Accepted for the pilot; ask the studio owner at the M3 demo | M3 |
| OI-B21 | Product owner 1a | The performance gate had not run since 0a. After 1a it passed with the short k6 profile only (`gate-perf-20261223T043609Z.md`); the pages and the class list have changed since | Full load profile on the 1b build, with the staff class list in the script | 1b, before the pull request is merged |
| OI-B22 | Product owner 1a | The schedule's intro says "Small groups of up to eight"; a class can have up to 30 seats | **In change proposal 2, awaiting approval** (D5: "Small groups at the wheel"; page text and baselines in 2a-fix) | 2a-fix |

## Copy and spec changes worth making (recorded 2026-12-22, increment 0b fix round, frontend)

The page specs are frozen at A2; the build shows the wording below until they are next changed.

| ID | Source | Issue | Proposed change |
|---|---|---|---|
| OI-C7 | 0b build | SCR-15's deactivate confirmation says "She will be signed out"; the build cannot know a person's pronoun and says "{name} will be signed out … Their email address…", with its own sentence for Invited people | Adopt "their" and add the invitee wording to SCR-15. **Approved with change proposal 1 (2026-12-23)** (K7) |
| OI-C8 | Design D-13 | SCR-06 offers only the spam folder when no email arrives | Add to the confirmation: "Still nothing? Check the address and try again, or call the studio on (212) 555-0147." ("try again" returns to the form). **Approved with change proposal 1 (2026-12-23)** (K6) |
| OI-C9 | SCR-15, AC-04.3 | The refusal for a teacher with upcoming classes should link to those classes; there are no class pages yet. The dialog shows the reason and "Close" | Add the link with the class list (1a, or 1b with reassignment), and say in SCR-15 that the refusal offers no second attempt. **Approved with change proposal 1 (2026-12-23)** (K7; the link is built in 1b) |
| OI-C10 | Design D-9 | SCR-15 gives no text under the role choice | Adopt "Current role: {role}. Admins can also manage staff accounts." and "{name} will be able to manage staff accounts the next time they open a page." **Approved with change proposal 1 (2026-12-23)** (K7) |
| OI-C11 | Design D-8 | `listStaffAccounts` cannot sort by status, so deactivated people are listed last and counted apart only while the whole list fits on one page (50) | Offer a status-aware sort and a count per status at the next contract change. **Approved with change proposal 1 (2026-12-23)** (K7: SCR-15 describes the list as built; the new sort is left out, §7) |
| OI-C12 | QA E-01, E-03, review R-6 | No spec covers a change whose answer is lost. The build reads back, then says what happened or that it could not be confirmed ("Your password may already be changed", "We couldn't confirm whether …") | Add the unknown-outcome state to SCR-07 and SCR-15. **Approved with change proposal 1 (2026-12-23)** (K5, K7) |

## Recorded in increment 1a (frontend)

| ID | Source | Issue | Proposed change |
|---|---|---|---|
| OI-D0 | SCR-01, contract | `ClassSummary` has no `priceUsd` or `promotionCutoff`, so schedule rows show neither the price nor "Waitlist open until …" | Add both at the next contract change (waitlist text from 3a). **Approved with change proposal 1 (2026-12-23)** (D1; fields and price in 1a-fix). **API fields built in 1a-fix** (the price on the page is the frontend part; waitlist line 3a) | **Price on the schedule rows built in 1a-fix.**
| OI-B12 (copy) | SCR-15, DI-12 | Built without a ux-designer text: under an Invited status, "Link expired? Deactivate this account and invite them again." | Add to SCR-15, or replace with the designer's wording. **Approved with change proposal 1 (2026-12-23)** (K7) |
| OI-C9 (still open) | AC-04.3 | 1a has no class page for staff, so the refusal still has no link | Add with the class list (1b). **Approved with change proposal 1 (2026-12-23)** (K7) **Built in 1b.** |
| OI-D1 | SCR-01, SCR-02, US-18 | No booking before 2a: the row action reads "See class" (outline), the class card has facts and the cancel-by line only, no "Book" button | Restore "Book a seat" / "Sign in to book" in 2a and 2b |
| OI-D2 | SCR-12, field rules | Built to the field rules and the API: start times in 5-minute steps (SCR-12 says 15), description at least 10 characters. Native date, time and select controls; the length list cannot offer 20 minutes, so AC-08.3's range stands as help text there | Update SCR-12. **Approved with change proposal 1 (2026-12-23)** (K8) |
| OI-D3 | SCR-12 | "Create class" opens the new class's public page, as the roster (SCR-13) does not exist | Go to the roster when it exists (2c) |
| OI-D4 | SCR-01 | Staff see "Back office" in the public header, not "Back to classes" (no class list yet); Booking rules and Visit are not linked until they exist (1b) | Rename and add in 1b **Built in 1b.** |
| OI-D5 | SCR-02, OI-2 | "Your teacher" shows the name only (the API has no biography). "Good to know" keeps the studio-wide sentences of the prototype that hold for every class | Owner to approve the sentences (C-07/C-08) |

## Recorded in the increment 1a fix round (frontend)

| ID | Source | Issue | Proposed change |
|---|---|---|---|
| OI-D6 | Design D1a-5, AC-09.1 | The row's date block shows day, weekday and month; the year is in the row's hidden text and in the headings of later years (SCR-01's "numeral, month, weekday"). AC-09.1 words it "Tue 12 Jan 2027" | Product owner to confirm that the visible row may leave the year out. **Approved with change proposal 1 (2026-12-23)** (AC-09.1 changed) |
| OI-D7 | Design D1a-2, D1a-8, D1a-9 | "Good to know" lost "No experience needed." and "Short nails help." (not true of every class). A full class says "This class is full." with "See other classes"; a started or cancelled one says so under the title on a handset. A failed class page says "Check your connection and try again. Or call the studio on …" without "Your booking has not been changed" | Update SCR-02 (supersedes the sentences named in OI-D5). **Approved with change proposal 1 (2026-12-23)** |
| OI-D8 | Design D1a-14, D1a-15 | On create, the description help no longer says "Changes are not emailed to people who have booked". The length list reads "2 hours". In the error list a clock-change reason starts "Start time: " | Update SCR-12; show the sentence on edit (1b). **Approved with change proposal 1 (2026-12-23), built in 1b.** |
| OI-D9 | Review 1a R-3, QA E-06 | SCR-12 has no unknown-outcome state. The build says "We couldn’t confirm …", links to a like class or to the schedule in a new tab, never claims success from a search, and does not send a class it has found again | Add the state to SCR-12. **Approved with change proposal 1 (2026-12-23)**. Still open, not in the proposal: an idempotency key on `createClass` would settle it (contract change) |
| OI-D10 | QA E-02, E-03 | An end on another day reads "11:00 PM – Sat 6 Mar, 7:00 AM EST". For a start within 24 hours the form preview uses the class page's "can’t be cancelled online" sentence; for a past start it shows the end only | Add both to SCR-12 and G3. **Approved with change proposal 1 (2026-12-23)** |
| OI-D11 | QA E-04, E-05 | After a session ends, the class form's entries are held in the tab's memory and returned only to the same person; a reload or closed tab loses them. Sign out asks first | Describe in SCR-12 and navigation.md (OI-3). **Approved with change proposal 1 (2026-12-23)** |
| OI-D12 | QA E-09 | `/office/classes` redirects to the overview until the class list exists | Replace with SCR-11 (1b) **Built in 1b.** |
| OI-D13 | Design D1a-4 | Safari has no picker for a time field, so "Start time" is typed there; the date field has an added "Open calendar" button, not yet tried on a real Safari | WebKit is tested in every gate; Safari itself is not (factory ADR-014): known limit |

## Recorded in the 1a-fix review

| ID | Source | Issue | Proposed change |
|---|---|---|---|
| OI-E1 | QA E-01, CR-1 | Chromium turns an accented domain into its `xn--` form inside the email field, so the invite dialog accepts `ana@bücher.example` there and sends the ASCII form; Firefox and WebKit refuse it. What is stored is ASCII, as the contract requires | **In 2a, before customer sign-up:** accept both forms everywhere or refuse the raw text in Chromium too, and test that an address typed in one browser signs in from another ⚠️ (untested). Then the criterion's wording |
| OI-E2 | QA E-03 | In an email field, spaces typed before the address move the caret to the start in Chromium and WebKit (`  x@example.com` becomes `@example.comx`) | Fix in the email inputs (sign-in, forgot password, invite dialog each have their own) before customer sign-up (2a) |
| OI-E3 | Design D1af-1 | On an empty schedule the "Times are New York time" note sits about 350 px below the message, because the kept height lies between them | With 1b: put the note directly under the message, keep the height below it, and show the note only once the answer is in. The E2E test "an empty schedule takes the loading rows' place" pins the present layout: replace it with a layout-shift measurement, don't delete it **Built in 1b.** |

## Defaults applied at the start of 1b (owner's standing instruction, for the next approval)

| ID | Question | Default applied |
|---|---|---|
| OI-F1 | SCR-11's question (called OI-7 there): "Upcoming" and "Last 30 days" as two tabs? | Yes. **In change proposal 2, awaiting approval** (D6) |
| OI-F2 | Q-UX-3: a "Visit" page | Yes, in the SCR-10 layout, sample content from `docs/content/`. **In change proposal 2, awaiting approval** (D6) |
| OI-F3 | Q-UX-4: a "Booking rules" page | Yes, in the SCR-10 layout. **In change proposal 2, awaiting approval** (D6) |

## Recorded in the 1b review

| ID | Source | Issue | Proposed change |
|---|---|---|---|
| OI-G1 | Design D-3, SCR-11 | The class list has no search, teacher or status filter, sort or price: `listStaffClasses` has no such parameters and `StaffClassListItem` no price. "See classes" from the deactivate refusal opens the whole list | Contract change, teacher filter first, then status and price; with the next contract change (2c touches the staff area). **In change proposal 2, approved 2026-12-23** (D2: teacher filter and price in 3c; search, status filter and sorting dropped) |
| OI-G2 | Design D-1, SCR-01, SCR-02, DI-07 | Until booking opens the schedule and the class page say "Online booking isn't open yet" and the heading reads "Pick a class", unlike the approved texts | **Temporary.** 2b restores the approved texts and removes "isn't open yet" everywhere, with new baselines |
| OI-G3 | Design N-5 | At 320x256 with 200% text the focused field is visible, but the half-scrolled top bar can still cut off its label | Scroll margin on the form fields, with the next change to the back-office shell |
| OI-G4 | Design round 2, SCR-12 | The time-lock notice says "cancel the class", which staff can't do between 2b (bookings lock the time) and 3b (cancelling) | 2b: word it for what staff can do then |
| OI-G5 | Factory pack review B-2 (2026-12-23) | Class form: title "A" is sent and saved, but the answer and the read-back are lost; the person puts the old title back while someone else changes the capacity. After the 412 the merge puts "A" back and calls it "their change" (`class-form-page.ts:556`, `class-form-model.ts:164`), because "own save" needs every field to match. Nothing is saved without another press | At the start of 2a: compare field by field with what was sent, as the pack's user form now does (`user-merge.ts`) |

## Recorded in the 2a review

| ID | Source | Issue | Proposed change |
|---|---|---|---|
| OI-H1 | Design round 2, N1 and N4 to N10 | Texts and one layout differ from the page specs approved with CR-2: SCR-07 (intro for someone who never signed up, address as wrapping text, "may already be set", outline button on a replaced link, invalid link; the answer to "Send a new link" promises no email, because over the hourly limit none goes out; a 403 with staff signed in), SCR-03 (answers after "Send it again", address meanwhile taken, with its own heading), SCR-06 (no "60 minutes"), booking rules | Bring the page specs in line at the next approval. AC-16.1's sentence is unchanged |
| OI-H2 | QA E-05 | The icon font is 4.0 MB for about 20 icons. It is loaded where an icon shows, sign-in and sign-up included | Subset the font at build time; before A4, and in the factory pack |
| OI-H3 | QA E-02, E-03 | Sign-out with a lost answer and an over-long password are fixed here | The factory pack has the same code: port with its next change |
| OI-H4 | Design round 3, P4 | Emails are plain, in the mail program's own type, with nothing of the brand; a wary person has little to check them against | Before A4, for every template: the studio's name in the brand colour, a system-safe serif heading, one button and the visible address of the link, a readable width, no remote images; the phone number; "If it wasn't you, ignore this email" as its own paragraph |
| OI-H5 | Design round 3, P3 | Sign-up opened from a class doesn't say that the class is remembered; sign-in does | 2b: "After you sign up, we'll take you back to {class}." |
| OI-H6 | QA round 2, Q1 | A sign-up link's form reloaded, or reached with Back after the password is set, says "This link isn't valid" though the emailed link still works or was used: the token has left the address. The page does say to open the emailed link again | A state of its own for "no link in the address": "Open the link in your email again", without "isn't valid"; with the page specs at the next approval |
| OI-H7 | QA A-02/Q2, design round 3 | /accessibility at 320 px with 200% text: "Accessib / ility" still breaks without a hyphen (minor, all text readable). The hyphenation rule works for "statement"; ⚠️ probably Chromium leaves capitalised words alone | Before A4: a soft hyphen in the visible heading only, kept out of the page title and the accessible name |

## Recorded in 2b

**Change proposal 3 (2026-12-24, waiting for approval)** covers OI-H1, OI-I2, OI-I3, OI-I5 and OI-J3 (documents), and OI-I4 (ADR-009), OI-J1 (ADR-007 point 5), OI-H2, OI-H4 and OI-H6 (all built in 2c-fix). OI-H7 and OI-I1 (waitlist 3a, cancelling a class 3b) stay open.

| ID | Source | Issue | Proposed change |
|---|---|---|---|
| OI-I1 | Frontend 2b, product owner on 2a | **Temporary.** Until cancelling works, texts differ from the page specs, AC-10.1 and AC-12.3: "Cancelling online isn't available yet ... call the studio" instead of "Cancel online until {t}"; no "See my bookings", "Join the waitlist" or "Open roster"; full classes say "See class"; the time-lock texts don't tell staff to cancel the class; the booking email says "You can cancel until {t}. Cancelling online isn't available yet: call the studio" (AC-18.1); a teacher who still teaches: "Reassign it first" without "or cancel" (AC-04.3) | Restore the approved texts: cancelling, My bookings and roster in 2c, waitlist in 3a, cancelling a class in 3b. 2b is not opened to customers without 2c |
| OI-I2 | Frontend 2b | Wording the specs don't have: busy, lost answer, another account, booking state not readable, the headings "Class full", "Not booked", "We're not sure yet" and "Your seat is confirmed", the question "Book {title} on {date}, {time}?", "You're now signed in as {name}. If you book now, the seat will be for {name}.", and "Something went wrong, so your seat wasn't booked." for SCR-02's "Your booking has not been changed" | All texts: `.factory/reports/fix-2b-design.md`. Bring SCR-02 in line at the next approval |
| OI-I3 | Code review 2b, R6 | The database's own checks behind the booking rules answer 409 without `existingId` and `waitlistOpen`. Unreachable while the class lock holds, and the page doesn't need them | Say so in the contract at the next change. Keep it: `LastSeatConcurrencyIT` tells the lock from the backstop by it |
| OI-I4 | Fix round 2b, R1 | The page checks who is signed in directly before it books and before it shows an answer. The server is asked who is signed in before the class is read again; right before sending, only this tab's memory is. A switch in another window in between (seconds on a slow network), or during the automatic CSRF resend, stays invisible, because the request and `MyBooking` name no customer | 2c-fix, with the contract: the page sends the account it books for, and the server refuses another one (change proposal 3, D1; ADR-009). **A4 condition "account check": the site isn't opened to customers before this is built and tested.** If D1 is refused, this issue stays open and the condition stays: A4 then needs the owner's written acceptance of the risk |
| OI-I5 | QA 2b, Q6 and Q7 | Two states the specs don't have: "This class has changed" (title, time or price differ from what the page showed: nothing is sent, the new facts are shown, a second press books) and "You've been signed out" (signed out elsewhere before the booking's answer came) | Add both to SCR-02 at the next approval |

## Recorded in 2c

| ID | Source | Issue | Proposed change |
|---|---|---|---|
| OI-J1 | Security review 2c, R3 | Somebody with a script can book and cancel one class in a loop. Only nginx's 100 requests a second per address limit it; every round leaves a row and two emails, and My bookings loads all rows of a customer (threat D-3) | Change proposal 3, D4: 20 bookings an hour and 5 of the same class in 24 hours per customer, then 429; built in 2c-fix. The same for joining waitlists, also built in 2c-fix. In NFR-12, FR-26 and FR-40 through CR-3 (A1). **A4 condition "booking limit": both built before real email goes out.** Page My bookings in SQL if G8 shows it |
| OI-J2 | QA 2c, Q4 | Duplicate | Joined with OI-B18 |
| OI-J3 | QA 2c, Q1; design round 2 | The roster shows cards below 1024 px (64em) instead of 860, and its rows by customer name; a question that doesn't fit its window opens at its title, not on the safe answer | SCR-13 and `_shared.md` G7 at the next approval, with SCR-08's new texts (`.factory/reports/fix-2c.md`) |

## Recorded after 2c

| ID | Source | Issue | Proposed change |
|---|---|---|---|
| OI-K1 | Pack review F2, after 2c | The edge is IPv4 only: an IPv6 visitor would reach Caddy from one Docker address and share one sign-in limit with all the others | **Before A4:** the domain gets no AAAA record (README; the runbook, not written yet, says it too). Full IPv6 later needs, together: a fixed IPv6 address for Caddy on the edge network, trust for that address in nginx, a test, and grouping the nginx limits by /64 (the API's limiter already does). Enabling IPv6 on the network alone is not enough |
| OI-K2 | Fix after 2c | A CDN or another proxy in front of Caddy would hide visitors' addresses: one shared limit again | **Before A4:** use none, or configure Caddy's and nginx's trust for it with a test |
| OI-K3 | Fix after 2c | nginx's error log still quotes the whole request line, query string included, when the API can't be reached or answers badly (the access log and the rate-limit messages don't) | **Before A4:** decide retention and access for the web container's log, or lower the error log to what carries no request line; write it in the runbook |
| OI-K4 | Fix after 2c | The approved documents don't name what was added: the `edge` network with Caddy's fixed address and Compose 2.23.1 (architecture §12, "Later (A4)"), and dev-plan's "set_real_ip_from Caddy's network" is now one address. architecture §12 does not mention that the edge is IPv4 only | **Before A4:** bring them in line at the next approval |
| OI-K5 | Review of the log and address fixes, P1 to P3 | Caddy's own error log may record an address with its query when `web` is down; `LogPiiIT` sends no refused body to link checks, resend and password reset; `StrictUuidAdvice` checks only the length (36 odd characters can name another id); refused access and staff changes aren't in the security log. The factory pack has the last two | With 3a's server work, Caddy's log before A4 |

## Recorded in 3a

| ID | Source | Issue | Proposed change |
|---|---|---|---|
| OI-L1 | Frontend 3a | Differences from the page specs: leaving on the class page asks in a dialog, not in place; the cancel questions and their answers no longer promise a free seat, because the waitlist may take it; other wording in `.factory/reports/frontend-dev-3a.md` | Settled in change proposal 3 (approved 2026-12-26) |
| OI-L2 | Frontend 3a | My bookings works out the waitlist's cut-off itself (start minus 2 hours): `MyWaitlistEntry.classInfo` has no `promotionCutoff` | Approved (D6): 2c-fix |
| OI-L3 | Review 3a | The first run of 3b's closing job reaches entries of classes already started | Closed in 3b: a class already started when the job first reaches it ends its entries without an email |
| OI-L4 | Design review 3a, D4 | Nobody sees how many are waiting before they join: the public class answer has no count | Settled: left out (change proposal 3) |
| OI-L5 | Fix round 3a | The schedule says "Join the waitlist" also to people who are already waiting or booked: its API is the same for everybody | Settled: accepted as built (change proposal 3) |
| OI-L6 | Design review 3a, round 2, N3 | Someone whose session ends while they join, book or leave lands on the general signed-out page, which doesn't say whether it worked. After signing in, the class page shows their real state. "You haven't joined yet" would be wrong after a lost answer | Approved (D6): 2c-fix |
| OI-L7 | Browser gate 3a, 2026-12-26 | **Explained, not an app fault.** One Chromium run got 401 for the tests' shared admin session from 00:39:41 UTC on. The exploratory QA run used the same worktree: at 00:39:33 it signed in on its own stack and overwrote `e2e/.auth/admin.json`, so the gate sent another server's session (access log of that stack: password reset 00:39:22, set 00:39:33, admin sign-in 00:39:33) | Closed. QA runs get their own worktree and stack (factory task 33). A failed gate now keeps its stack's logs |
| OI-L8 | QA 3a, Q1 | The class page can say "press Leave the waitlist again" when that button has gone: the class was moved so that its waitlist is closed, or it has started, while the page stood open. My bookings still offers leaving. Also (review R1): My bookings can say "You have a seat" about a seat that has been cancelled since on another device; the class page no longer does | Closed in 3b: built with tests on both pages |
| OI-L9 | QA 3a, Q3 | Playwright's WebKit at 390x800: a mouse click on "Leave waitlist" in the question can land beside the button; nothing is sent, a second click works. Touch, keyboard, the other browsers and the other widths work. Cause not known, not checked in real Safari | Closed in 3b: WebKit narrowed a hovered dialog button; its width is fixed, with a browser test |
| OI-L10 | QA 3a, Q2 and Q4 | My bookings: after the closing time a waiting place still reads "The waitlist closes ..." with a time that has passed (cause: OI-L2). Somebody who booked a free seat after the waitlist closed sees the class as Booked under Coming up and as "Waitlist closed, no seat" under Past (as AC-29.3 and 29.4 say) | Approved (D6): the closing time in 2c-fix; the second part stays as AC-29.3 and 29.4 say |
| OI-M1 | Design review 3b | Differences from the page specs: the staff class list and the roster are cards below 1100 px (specs: a table from 860), because the table cut a button at 1024; the refused delete keeps the label "Cancel class" (AC-14.2) although it only opens the question (the critic proposes "Review cancelling"); other wording in `.factory/reports/frontend-dev-3b.md` and `fix-3b.md` | Settled in change proposal 3 |
| OI-M2 | Backend review 3b, B2 | A class moved to a later time takes a waitlist again (follows from FR-59 and FR-42; a move needs nobody booked or waiting). ADR-001 section 6 and data-model.md don't say so | Settled: in ADR-001 and data-model.md |
| OI-M3 | Backend review 3b, B3 | The "No seat came free" email is not quite true when a seat was freed at the very moment the waitlist closed: the seat is free and anyone can book it (AC-28.9) | **Before real customers.** Approved (D6): 2c-fix |
| OI-M4 | Backend 3b | SCR-13 expects the rows of a cancelled class as "Cancelled by the studio"; the approved API answers an empty roster, and the page says "This class has been cancelled. Nobody is booked on it." Staff can't look up afterwards who was affected | **Before real customers.** Approved (D5): booked people in 2c-fix, waiting people in 3c |
| OI-M5 | Backend review 3b, B7 | The email outbox has a new end state `SKIPPED` (an email that stopped being true before it was sent; migration `V202612251020`, widens a CHECK only). data-model.md and ADR-005 don't name it | Settled: in data-model.md and ADR-005 |

## Recorded in 2c-fix

| ID | Source | Issue | Proposed change |
|---|---|---|---|
| OI-N1 | Design reviews of 2c-fix, 2026-12-26 | Wording that goes beyond the approved specs. **Built:** after "A different account is signed in" the page says whom the next press is for, also when joining ("If you join now, the place will be for Ben Cole."), cancelling ("If you cancel now, Ben Cole's booking will be cancelled.") and leaving; the chip "Waitlist closed, no seat" on a waiting place whose waitlist has closed; the button "See my bookings" in "Booking confirmed" and "You have a seat". AC-18.9 says that the confirmation "holds only the booking details, the cancel-by time and the studio's contact details"; the approved D3 asks for one button per email, so the criterion should name it. The staff invitation ends with "If you weren't expecting this, ignore this email: nothing happens until the link is used." instead of "If it wasn't you". Also: over the limit after an unsettled try, "We can't see a booking of yours, and can't say whether your earlier try made one", and the same for joining; "We couldn't confirm whether the other account joined the waitlist."; "This booking can't be cancelled online." in an email sent after the class started. **Proposed, not built:** SCR-17 "Sign in to see whether your last action went through."; under the chip of a cancelled roster "This class isn't taking place. Call anyone who may have missed the email." | The owner decides at the next design approval; SCR-02, 08, 13, 17 and AC-18.9 then follow |
| OI-N2 | QA 2c-fix, Q1 | When the icon font can't be loaded at all, icon boxes show the first letters of the icon's name ("me", "mo"). Older than 2c-fix; the accessible names are right | With the next change to the icons: hide the text until the font has loaded, or for good if it fails (then an empty box beside its label; icon-only buttons need a visible fallback) |

## Recorded in 3c

| ID | Source | Issue | Proposed change |
|---|---|---|---|
| OI-P1 | Design D5, SCR-14, AC-24.1 | SCR-14 says "Ana Ruiz is booked. She was emailed." The build can't know a person's pronoun, or that an email arrived, and says "{name} is booked. We’re sending them an email." | Adopt the built text in SCR-14 |
| OI-P2 | Design D3, SCR-13 "Behaviour by time" and "Responsive" | Built, below 1100 px: the attendance buttons come directly under the name, with no "Attendance" label, then email, phone and booking time (SCR-13 puts them last). After the start the three disabled buttons and their reason stand below the lists, so that the first mark is on the first screen | Say both in SCR-13 |
| OI-P3 | Design D1, D2, review M2, SCR-13 "States" | SCR-13 says of a failed row action "banner". A mark that wasn't saved is said with that person, under the buttons, until pressed again or settled, and the focus stays. A box above the lists only for another account, the end of the window, and a person no longer listed. "{name} marked {mark}." is announced and not shown; "Saving…" has a line of its own that is always there; "Not marked" keeps its place once marked | Say so in SCR-13 |
| OI-P4 | Frontend 3c, SCR-13, SCR-14 | Other wording and choices of 3c that the specs don't have: `.factory/reports/frontend-dev-3c.md` ("Texts and design that differ") | Bring SCR-11, 13 and 14 in line |
| OI-P5 | Design D5 | Texts of earlier increments also say that an email arrived or will: "{n} people were emailed." and "Anyone who was booked or waiting is emailed." (cancelling a class), "We’ve emailed the details to {email}." (own booking), "{name} will be emailed …" (cancel question). Left unchanged | Decide at the next approval whether they say "we’re sending" too |
