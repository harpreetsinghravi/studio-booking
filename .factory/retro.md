# Micro-retros (one per increment, at most 10 lines)

## 0a (2026-12-22)
- Gate failures before review: E2E (4 tests), then G6-secrets twice and G2-backend-format once (invented passphrases in tests; an edit not formatted). All environment or agent errors, none were product bugs.
- Review: 3 rounds, 38 findings recorded (15 major, 0 blockers). The gate was green before the review started, so every major was invisible to it.
- Root causes: standards violations in the pack template (logging, XFF, bcrypt limit), concurrency never tested (lock-out, outbox), component-library defaults (labels, focus, buttons), fixes that caused new findings (announcer text, dialog height at one size only).
- Worked well: reviewers proving findings with probes; a separate fixer; re-review on a rebuilt stack.
- Improvement: backport fixes and their tests to the pack (factory work-queue task 20); run format and secret scan before every commit of test code; ask fixers to test 200% text and short windows in the first round.

## 0b (2026-12-22)
- Gate: first pass on the first try; later failures were a count taken too early in a test, two specs with too little time for two emails, and one intermittent axe failure (OI-B10, unexplained).
- Review: 2 rounds, 17 findings (3 major, 0 blockers), against 38 (15 major) in 0a. One major was a screenshot made by the orchestrator in an impossible state.
- Root causes: a configuration that was never checked for effect (database timeouts, from 0a), answers lost after the server had saved, screens for refused actions.
- Worked well: 0a's lessons in the build hand-off; reviewers' concurrency storms; attaching axe's data to failures.
- Orchestrator errors: blamed load for an intermittent failure before testing the idea; one commit message said "gate passed" when it hadn't (corrected before any push).
- Improvement: assert configuration by its effect, not its presence; stub refusals only where the real server would give them; read a gate result before writing the commit.

## 1a (2026-12-22)
- Gate: the first full run failed one test in two browsers (time for two emails, the same cause as in 0b; now fixed in the mail helper for every test).
- Review: 22 findings (6 major, 0 blockers) in 3 rounds. The majors: a two-digit year broke the class form, the phone menu moved, fixed text that wasn't true for every class, misleading status on phones, missing picker buttons.
- Root causes: input nobody tried (year 0027), copy taken from a prototype as if it were true for all classes, and fixes that caused new findings (kept rows after Back, kept entries after a session end).
- Worked well: all browsers from the first gate; a fresh reviewer for the last round found what the long-running one had not; stopping at a clean point to repair the factory.
- Cost: the plan's 5-hour limit stopped all reviewers once (PD-20).
- Improvement: when a fix keeps state (rows, entries), list in its hand-off when that state must be forgotten, and test it.

## 1a-fix (2026-12-23)
- Gate: green before review; the first final run failed on lint in a test the orchestrator had just written and not linted. CI failed once on Maven Central's rate limit (PD-27), not on the code.
- Review: 1 round, 7 findings, all minor (1a: 22, 6 major). 4 fixed and verified, 3 open issues (OI-E1 to OI-E3).
- Root causes: a regex checked for time but not for stack depth; a page that went on after the person had left it (also in the pack, PD-26).
- Worked well: a small increment with one theme; fixes with tests shown failing first; reviews and factory work side by side.
- Improvement: lint every test file before committing it; a form page's tests include leaving while the request is open.

## 1b (2026-12-23)
- Gate: first run failed one outdated E2E address; then green, last in four browsers. The orchestrator's own title fix broke three unit tests; repeated with and without it, the cause was the fix, not machine load.
- Review: 2 rounds, 33 findings (5 major, 0 blockers): booking wording against the new pages, an accessibility statement that claimed too much, focus lost when paging, missing list filters not recorded, an old test address.
- New: a real screen reader (NVDA, by tool). Its first run found an error summary that never said the error, passed by axe and two reviews, in the factory template too.
- Root causes: text that describes the finished app shown in the unfinished one; claims written before the check; controls that vanish while their page loads.
- Worked well: a fresh developer for the fixes; proving the summary fix on NVDA against the old version before building it in.
- Improvement: a statement about checks is written after them, from the reports; every control that disappears on use has a test for where the focus goes.

## 2a with 2a-fix (2026-12-23 and 24)
- Gate: green in four browsers on 3985a08, then two red runs after it: a real 16 px jump on handsets that one full run in two had let through, and two E2E expectations of markup the orchestrator had just changed.
- Review: 50 findings, 0 blockers. A gap in the approved design (a stranger could prepare an account on someone else's address) led to change proposal 2 before merging.
- NVDA found what axe, two reviews and QA had not: a label read into the address. Half of its failures were the harness: the tool clicks the middle of the page, which on a form is a field.
- Root causes: CSS spacing taken for a separation in the text (again, as SR-01); limits read as "sent" in messages; a setting the backend knew and the containers did not.
- Worked well: reviewers with a narrow brief and a word limit; pictures of every state from the real app by script; gate parts side by side.
- Improvement: after changing markup, search unit, E2E and screen reader tests for the old text before a full run; push early, so that NVDA runs during the review and not after it.

## 2b (2026-12-24)
- Gate: two red runs, neither from the app: a text pattern that didn't allow for a leading space, and a test seed that hit the request time limit on GitHub's slower machines. The seed had been run only on this Mac.
- Review: 29 findings, 0 blockers, 3 major: a late booking answer shown to the next person signed in; a success message smaller than a red "Full"; pictures taken before the state was final.
- Root causes: "is this still the same page" was asked, "is this still the same person" was not; a concurrency test that a second safety net made pass without the first.
- Worked well: backend and frontend built side by side on an approved contract; the real stack from a second checkout while fixes went on; removing the lock on purpose to see the test fail; exploratory testing with the database counted afterwards.
- Improvement: every concurrency test is shown failing without its lock before review; every store that waits for an answer checks the person after each wait.

## 2c (2026-12-25), slice 2 complete
- Gate: two red runs, all on the tests' side: three expectations from before 2c, a helper that signed up "a new customer" with the admin's session, a locator that didn't know the phone layout.
- Review: 31 findings, 0 blockers, 5 major: a cancel question in library dress with the dangerous answer loudest; no way to book again; past classes that looked live; names cut in two on the roster; the outdated tests.
- Exploratory testing found what nobody had looked at: the width between phone and desk (860 px), and a double click that closes a question, or answers it on a phone.
- Root causes: pictures only at 1280, 390 and 320; new pages tested one press at a time; no agreed look for questions on customer pages.
- Worked well: NVDA green at the first try (labels, names and wrapped lines were in the brief); the lessons of 2b in the hand-offs, so nothing of one person was shown to another; the fixer on the real stack.
- Improvement: pictures also at 860 and 1024 for tables; a double click on every button that opens a question; a browser test that no word is split.

## 3a (2026-12-25 and 26)
- Gate: three red runs, none of them a fault of the waitlist: outdated baselines on GitHub; a stack kept from earlier runs with 198 teachers (28 failures); a QA run in the same worktree that overwrote the admin session file (73 failures, 63 or more from that). The third also met a real, older fault: a label no element of that kind may carry, on three loading placeholders.
- Review: 36 findings, 0 blockers, 5 major: automatic booking not plain enough before and while waiting, a closed waitlist unclear, the device's clock deciding the cut-off, the placeholders. 24 of 24 criteria met; 7 minors carried (OI-J1, L2, L6, L8 to L10).
- Exploratory testing: chains of ten waiting, parallel rounds, both clock changes: no lost seat, wrong order or double email.
- Root causes: a page that worked out a deadline itself; "we couldn't" said where only "we don't know" was true, found in four places one after the other; agents sharing a worktree, a stack and a session file.
- Worked well: the invariant query on every concurrency test; clocks wrong both ways; the browser gate in two halves on two empty stacks (11 minutes instead of 16); the server's own log, which named the culprit.
- Improvement: QA gets its own worktree and stack; after a fault in one message, every message of that kind is checked in the same round, on every page; a scan of each loading state.

## 3b (2026-12-25 and 26)
- Gate: GitHub red once (a store 60% tested, SpotBugs, old baselines), Firefox red twice. The second red run was a real fault from 0b: focus lost when a list comes back in another order.
- Review: 34 findings, 0 blockers, 10 major. Most were one kind: after a lost answer a page said as fact what it could not know; it took three rounds until every place was found.
- QA on its own stack: nobody promoted after the cut-off, no wrong recipient; one finding (focus after "has started").
- Root causes: a failing test taken for flaky before the page was measured; an unplanned migration that nobody held against the approval rule; a request to the owner that had grown old.
- Worked well: worktree and stack of their own for QA and gates; the shared memory of lost answers; the product owner's review, which found the missing approval; pictures that turned out to be the stub's fault, checked before anything was changed.
- Improvement: measure first (what has the focus, what does the server say); a new migration with a DROP needs its approval before review; a request is checked for age before it is repeated.

## 2c-fix (2026-12-26), change proposal 3
- Gate: no fault of the app in any red run. A text test that stumbled over an invisible double space, a test file that read the app's folder in a container without it, and a server suite that ran out of 100 database connections because every test context kept ten.
- Review: 24 findings, 0 blockers, 4 major: joining didn't say for whom, two pictures cut off, emails that said "cancel online" without a way to it, an icon check that could be got round.
- QA: 187 hand-made requests, 32 cases in a shared browser, 275 emails: nothing reached the wrong person.
- Root causes: pictures not opened by those who took them; a scanner where the compiler could decide; the approved D3 and AC-18.9 disagree about a button in an email, and nobody saw it before the product owner's review.
- Worked well: three builders side by side, the icons in a worktree of their own; an answer table written early for the frontend; icon names as a type; the emails rendered as pictures.
- Improvement: when a change proposal touches a text, its criteria are searched for "only" and "word for word"; a gate's copied reports are checked for failures before they are used; test pools that open on demand go into the pack.

## 3c (2026-12-26 and 27)
- Gate: red runs were all the tests' fault: a click inside the double-click guard, a start time off the 5-minute step, the attendance test kept out of Firefox and WebKit by the orchestrator, a place measured while the fonts arrived (1 pixel for 20 ms), a worktree without the server's reports.
- Review: 55 findings, 0 blockers, 11 major, all fixed and verified; 3 minors carried (OI-P7 and the capture guard of the log tests). The one in the way of the task: marks that moved, failed unseen or replaced each other's message while a teacher marks quickly. The fix for "the page doesn't notice the start" brought a major of its own (the page jumped by itself).
- QA on its own stack: 30 races, about 200 hand-made requests, no wrong seat, mark or email. It found a second choice dropped while the first was saving, and search text in the log after a malformed request.
- NVDA found what no review or scan could: after staff booked a customer the result was never said, because the live region was behind the closing dialog. The orchestrator saw that failed run an hour late, among cancelled ones.
- GitHub was red where this Mac was green: one new test class switched Hibernate's statement counter off for every later one, so nine classes' limits passed on a count of 0. The file order decided who was blind. Now one shared counter that fails on 0.
- Root causes: pictures with two or three people instead of a full class; a background read built with more triggers than its purpose needed; log tests that asserted on a name they never used.
- Worked well: backend and frontend side by side with an answer table; the same reviewers through every round; mutation checks, which found tests that couldn't fail; the product owner's review, which found the gap in the privacy notice.
- Improvement: stubs with a realistic number of people from the first picture; a fix is made smaller before it is guarded; final gates start only after the product owner's review, because its conditions change the code (two runs were thrown away).

## 4a (2026-12-27 and 28), My account
- Gate: first run against the real server green (396 of 396). Later red runs: a real race (cancelling behind one's own closure answered 404), found by the test of mixed operations in 1 of 20 repetitions; SpotBugs, which the local fast gate doesn't run; two tests of our own (the wide header's button on a phone, a page reloaded while requests were under way).
- Review: 41 findings, no blocker, 9 major, all fixed and verified, 2 minors carried (OI-Q14, OI-Q15); the majors were of three kinds: whose page is this and what do we know after a lost answer (four), promises about erasing that weren't exact (two: a password left in the field, an address said to be gone), and a restore that reported success with an empty or missing closure log.
- QA on its own stack: closures with every mix, 80 races, a search of database, logs and browser proved on planted data, a download checked field by field, the runbook followed. Two minor findings.
- Root causes: flags instead of one stated question ("whose page, what is in doubt"); a guard that tested a state the container never has; mobile tests first run in the final gate.
- Worked well: the draft pull request on the first day (NVDA passed at once and found nothing late); one test that reads every column of every table; the product owner's review before the final runs; a second reviewer for the orchestrator's own fixes.
- Improvement: the first real-server run includes the phone project; SpotBugs in the local gate before the first push; a safety check is tried in the built image, not only in a unit test; the reviewer's confirmation is entered only after it was given (the orchestrator had entered three of its own fixes too early).


## 4b (2026-12-28 and 29), the daily run, email and password
- Gate: the first full run was green but for the pictures; the final one too (1,725 browser tests, both halves; GitHub and NVDA green on the same commit). One NVDA test expected "@" where it says "at".
- Review: 38 findings, no blocker, 13 major, 36 fixed and verified, 2 carried to 4c by CR-4 (D1, D6). The serious ones: a stop switch that no compose file passed on, a restore that led into the deletions, a limit that blocked the job for good, a clock fault that ended it silently, a page that let somebody act while nobody could be named, and operating instructions that had never worked after a real deployment.
- QA on its own stack: no major; an old message left above "your email change was cancelled", and three sentences in the notice.
- Root causes: a limit tested at its edge and not over the days after it; load data below every limit; a runbook rehearsed with files prepared for the rehearsal.
- Worked well: a second reviewer for the backend, who found what the first and the fixer had missed; critics who walk through cases day by day; the pictures of the emails before the merge.
- Improvement: instructions are run from the files a deployment leaves behind; limits are tested over days; the Mac is kept awake (one review took eleven hours over night); after a cleared session the running agents must be in the note.
