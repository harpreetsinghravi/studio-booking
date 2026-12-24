# Change proposal 2: Studio Booking

2026-12-23, architect. The edits are ready on the branch `design/change-proposal-2` and take effect after your approval. Nothing here is in force yet.

## 1. Summary for the owner

Building customer accounts (increment 2a) showed a security gap in the approved design. This proposal closes it and settles five smaller points that were waiting for the next approval, so you decide once and re-approve once.

**The gap.** A stranger can sign up with your customer's email address and a password the stranger picks. If the customer then opens the link in the email, the account becomes active with the stranger's password. The stranger can book in the customer's name and see the account. Even a mail filter that opens links by itself could set this off. No real person is at risk today: the app runs only on your Mac, with test data.

**Decisions**

| # | Question | Recommended | What changes for people |
|---|---|---|---|
| D1 | Close the gap by asking for the password after the email link, not on the sign-up form? | **Yes** | The sign-up form gets shorter. The link in the email opens a page where the person chooses a password, then signs in. Someone whose address was used by a stranger can simply sign up, or ask for a new link |
| D2 | Class list for staff: add a teacher filter and the price, and drop search, status filter and sorting? | **Yes, with the roster work (2c)** | Staff can show one teacher's classes and see prices. They don't get the search, status filter and sorting that the approved picture showed |
| D3 | Say that a tool checks the site with a screen reader, instead of "manual VoiceOver check"? | **Yes** | Nothing on screen. The documents say what is really done (NVDA, run by a tool) and what isn't: no VoiceOver, no person who uses a screen reader |
| D4 | Privacy notice: state the deletion periods now, and say that automatic deletion isn't on yet? | **Yes, as built** | Visitors read the periods and an honest note. Deletion must work before the site opens to real customers |
| D5 | "Small groups of up to eight" becomes "Small groups", because a class can have 30 seats? | **Yes** | One sentence on the home page. Each class shows its own number of seats |
| D6 | Confirm three things already built: two tabs in the class list, the pages "Visit" and "Booking rules", and that signing up doesn't sign you in? | **Yes, all three** | Nothing changes on screen |

**Two rules that come with D1**
- **An unfinished sign-up never blocks an address.** You can still invite a teacher, and a customer can still change to an address, that a stranger signed up with; the unfinished sign-up is deleted.
- **Whoever chooses the password confirms being 18 or older and agrees to the terms.** The page says so before the button, because a stranger may have filled in the form.

**Small risks stay.** The main one: if a customer mistypes their address, the owner of that mailbox can see the name and phone number they typed. All four are in section 2, "What remains".

**Not seen yet.** You decide on text: nobody has seen the new pages as pictures. They will be checked, on desktop and phone, before they are merged.

**Cost.** About **1.2 factory sessions**, one review pass included (0.6 to 2.2; judgement, not calibrated ⚠️). The project goes from about 19.9 to about 21.1 expected sessions, inside the 16–22 you accepted. The price and the hosting cost stay $0. No new service or technology.

**Approvals:** **CR-2**, then **A1** and **A2**. D1 also needs **X-db-destructive** for a small database change (section 2, "Database"): it loses nothing except the passwords of unconfirmed test accounts.

**When.** The fix is built on the 2a branch, and both are merged together after your approvals. 2a waits for them, and booking (2b) starts after that. The site must not go online without the fix.

**To answer:** "accept all recommendations", or name the ones you want different.

---

## 2. D1. The password is chosen after the email link

**Source:** `.factory/reports/backend-dev-2a.md`, "For the architect" 1, 2 and 4; findings R6 and R7 of the 2a review. **Type:** requirement change: CR-2, A1 and A2.

### Is the risk real? Yes

| Where | What it says or does |
|---|---|
| FR-09, AC-15.1, `signUp` | The password is taken at sign-up, from whoever fills in the form |
| FR-12, AC-16.1, `confirmEmail` | Opening the link makes the account Active. Nobody is asked anything |
| `CustomerSignUps.signUp`, `EmailConfirmations.confirm`, `Account.confirmEmail` | The code does the same: the stored hash stays, and sessions stay too |
| `confirm-email-page.ts` (R7) | The page uses the link as soon as it loads, without a click. A mail security scanner that renders links with JavaScript could activate a stranger's account while the owner of the address does nothing ⚠️ (follows from the code; not tried with a scanner) |
| `EmailRenderer.confirmEmail` | The email says "do not open the link" if you didn't sign up. That is the only protection today, and it doesn't stop a scanner |
| FR-11, FR-20, `PasswordResets` | An unconfirmed address can't sign up again (409) and gets no reset link. The owner of the address is locked out. The 7-day deletion that would free it (FR-89) is built only in 4b |
| Architecture §9 | S-3 covers a stolen link and I-3 covers finding out who has an account. No row covers who chose the password |

**What the stranger gets:** a confirmed account in someone else's name, until that person resets the password (which does end the stranger's sessions, FR-21). It holds bookings, and it can cause no-shows. It gives no access to other accounts, staff functions or payments. Rated **medium**.

**What the guidance says**
- **OWASP, Email Validation and Verification, "Prevent Account Pre-Hijacking":** "Proof of mailbox control does not establish who chose a password already stored for that address." The pending password and sessions must be made unusable, also when the owner claims the address through a password reset, and pending account changes must be cancelled. [S1]
- **The pre-hijacking study (Sudhodanan and Paverd, USENIX Security 2022):** at least 35 of 75 popular services were open to an attack of this family. The root cause is an account that can be used before the address is verified. Deleting unverified accounts sooner narrows the window but doesn't close it. The study assumes the victim ignores the verification email, so our case, where the link is opened, is a close relative and not one of its five named attacks. [S2]
- **OWASP ASVS 5.0:** no requirement in its authentication chapter names this attack. 6.4.1 (level 1) requires activation codes to be random, short-lived or single-use, and never to become the long-term password. 6.3.8 (level 3) asks that registration doesn't reveal valid users; we knowingly don't meet that (ASSUMPTION-19). [S3]
- **NIST SP 800-63B-4:** email is not allowed as an out-of-band sign-in factor, but codes that validate an address are a different thing and allowed (§3.1.3.1). Recovery codes sent by email may live at most 24 hours (§4.2). Our link is within that. [S4]
- **OWASP, Forgot Password:** don't sign people in automatically after they set a password by link. [S5]

### Options

| Option | The owner opens the link | A scanner opens the link | Frees a blocked address? | Ease for an honest customer | Work |
|---|---|---|---|---|---|
| A. Leave it; rely on the email's warning | Open | Open | No | As today | None |
| A2. Leave it, but add a "Confirm" button | **Open:** people press it | Closed, unless it presses buttons | No | One click more | Small |
| **B. No password at sign-up; choose it through the link (recommended)** | **Closed.** No password exists before the mailbox is proven | **Closed.** Opening changes nothing; a new password must be typed | **Yes,** by signing up again or asking for a reset; a staff invitation or an email change takes the address over | Same pages as today. The password is typed twice on one page, and no longer on the form | About 0.5 session |
| C. Keep the password at sign-up and ask for it again on the confirm page | Closed: the owner doesn't know it | Closed, same reason | Not by itself: the owner of a hijacked address also needs B's page | Shortest: confirming could also sign in | About as much as B, with two ways to do one thing |
| D. A new sign-up replaces an unconfirmed one, nothing else | Open. The last one to sign up wins, and that can be the stranger | Open | Yes | As today | Small. **Part of B** |
| E. "I didn't sign up" link in the email | Closed only if the person reads it and acts | **Worse:** the scanner opens both links | Yes, after a click | As today | Small |
| F. Ask only for the email address; everything else after the link | Closed, and nothing a stranger types is kept | Closed | Yes | Long form after the email detour; mistakes show late | About 0.8 ⚠️. Rewrites US-15 and three database rules |

**Why B**
- **The rule becomes simple and can be checked by the database:** an unconfirmed account has no password. There is no session, credential or pending change to clean up.
- **It reuses what is built.** Staff already choose their password this way: `setPasswordWithLink`, SCR-07, the link check, the lost-answer handling and the concurrency test.
- **Ignoring the email is safe,** and so is opening the link. So neither the warning nor option E is needed.
- **Later work gets smaller.** Someone who can't sign in can't meet a booking refusal, so 2b and 3a don't build that state, and the "Confirm your email" banner goes.
- **C** needs less change to 2a, but still stores the stranger's password and still needs B's page for the real owner.
- **F** is the purest. What it adds over B is small (see "What remains").

**If you refuse B,** take at least A2 and D, and let an unconfirmed address ask for a new link. That removes the scanner and the blocked address, but not the gap itself.

### What belongs here, and what is a plain fix

| Finding | Where it goes |
|---|---|
| R7: the page confirms without a click | **This proposal.** AC-16.1 and SCR-05 say that opening the link confirms. B removes that page for sign-up, so 2a needs no separate patch. SCR-05 for email changes (4b) gets a button |
| R6: one mailbox can be flooded through `ana+1@`, `ana+2@` | **This proposal.** NFR-12 counts resends per address, not first sign-ups, and has no shared count for "+" variants. New rule under "Email flooding" |
| R6: an IPv6 client can move within its /64 network | **Plain fix, in 2a.** NFR-12 wants 30 attempts per connection. For IPv6 the limiter uses the first 64 bits as the key, for every per-IP limit. No criterion changes. One home or office then shares a limit, as it already does behind one IPv4 address. ADR-007 records it. The same applies to the nginx limit at go-live (A4) |
| ADR-007 names no sign-up limit | **Plain correction.** The contract already lists 429 for `signUp`; the built limit (30 per IP per 15 minutes) is written into ADR-007 |

### How it works afterwards

| Situation | Behaviour |
|---|---|
| Sign up | Name, email, optional phone, 18+. Unconfirmed account **without a password**. Answer 201, no session |
| Open the link | Nothing changes yet. The page shows the address it is for, asks for a password (twice, as for staff) and says before the button that setting it confirms being 18 or older, agreeing to the terms and having read the privacy notice, with both links. Saving it uses the link, stores the time of that confirmation and makes the account Active, in one transaction |
| Then | "Your account is ready." and Sign in, which returns to the class (FR-19). No automatic sign-in [S5] |
| The 24-hour link | Stays: 24 hours, single use, a newer one replaces it |
| Link expired or replaced | "Send a new link", as today, using the old link as proof |
| No email arrived | "Send it again" on "Check your email" repeats the sign-up |
| Sign up again with an unconfirmed address | Same answer as the first time. Name, phone and 18+ time are replaced, the old link stops working, a new one is sent, and the 7 days start again |
| Password reset for an unconfirmed address | The same neutral message. The person gets a new sign-up link (24 hours) instead of nothing |
| Sign in while unconfirmed | "Email or password is incorrect", with the usual timing. The page tells everyone "Just signed up? Use the link in our email to choose a password." |
| Staff invitation or first admin with an unconfirmed address | The unfinished sign-up is deleted and its link stops working; the invitation goes out as usual. If its password was set first, the invitation is refused as today |
| Email change to an unconfirmed address (4b) | Accepted. The unfinished sign-up is deleted when the change is confirmed, not before |
| A confirmed address signs up again | Unchanged: "An account with this email already exists..." (ASSUMPTION-19) |

**Enumeration.** No new signal. A new address and an unconfirmed one get the same answer; only a confirmed account or a staff account answers 409, as approved. The answer loses the account's `id`: nobody needs it, and it holds the creation time, which would show that a sign-up was already pending. The password page names the address only for a working link. Its holder got the link at that address and can already set the password, so they learn nothing new; without a working link, no address is shown (ADR-004 point 3).

**Email flooding (R6).** Every confirmation email counts, the first one included. There are two counts, so a mailbox gets at most 10 an hour:
- **5 per hour for the exact address.**
- **5 per hour shared by all "+" variants of a mailbox,** such as `ana+1@` and `ana+2@`; they stay separate accounts. They can't use up the count of `ana@`.

The address is judged first: a confirmed one gets its 409 whatever the counts say. Only a new or unconfirmed one takes a place, and a failed sign-up gives it back. Over the limit the answer is the same, nothing is stored or sent, and the last link keeps working. The hour ends at exactly 60 minutes. `accounts` judges the address and asks `auth` for a place through a port, because it may not depend on `auth` (ADR-007). Password resets keep their own limit of 5 per address. Emails that confirm a new address (4b) get the same two limits in counts of their own; in a shared count they could block a sign-up. Not covered: other alias styles, such as dots in Gmail addresses.

**NFR-20 (schedule to confirmed booking in 5 minutes).** Sign-up form → email → password → sign in → class. The number of pages is the same as today. The extra typing is estimated at 10 to 20 seconds ⚠️; the UAT script measures it.

**What remains (accepted by approving this proposal, recorded in architecture §9.3)**
1. **A stranger's details.** An account can start with a name and phone number that a stranger typed. That can happen to someone who never signed up and follows the link. It can also happen to someone who did: if a stranger signs up again with Ana's address, her link says "replaced, use the most recent email", and the newest link belongs to the stranger's details. Ana holds the only password and can correct both in My account (4a). Staff could call a wrong number until then.
2. **A mistyped address.** If Eve types someone else's address by mistake, the owner of that mailbox gets the link. They can set a password, and then see the name and phone number Eve typed. "Go back and correct it" starts a second sign-up and doesn't cancel the first: nothing proves that the same person is correcting it, so a cancel button would let anyone cancel other people's sign-ups. The link dies after 24 hours. The holder can ask for a new one until the unfinished account is deleted, 7 days after its latest sign-up (built in 4b, before the site goes online). If they did set a password, it is their account, and it stays until they close it or it is deleted for inactivity.
3. **Blocked emails.** A stranger can use up the 5 confirmation emails of an address, and can do so again every hour. Its owner then gets no new link for up to an hour at a time. The last link sent to that address is less than an hour old and works for its 24 hours, so the owner can still finish.
4. **Addresses with a "+".** Someone who signs up with an address like `ana+pottery@` can be kept out for as long as a stranger keeps using up the shared count, without having a working link. The plain address still works.

**A second gap found on the way (4b, not built yet).** ADR-004 cancels open reset links when an email change is confirmed, but not the reverse. Someone with a stolen session could ask to change the address to their own; the customer resets the password; the stranger then confirms the change and owns the account. The study calls this the "unexpired email change" attack [S2]. **Rule added:** setting or changing a password cancels a pending email change.

### Database
One migration, `V…__unconfirmed_accounts_have_no_password.sql`:
```sql
-- FR-09, FR-12 (CR-2): no credential exists before the mailbox is proven.
alter table accounts drop constraint ck_accounts_password_presence;
update accounts set password_hash = null where status = 'UNCONFIRMED';
alter table accounts add constraint ck_accounts_password_presence check (
    (password_hash is null) = (status in ('UNCONFIRMED', 'INVITED', 'DEACTIVATED')));
```
Only local test databases exist. Unconfirmed test accounts lose their password and use "Forgot your password?". The factory's database rules ask for the X-db-destructive approval for any DROP or bulk UPDATE, so it is requested. Without that approval, the same behaviour is possible by storing the hash of a random value nobody knows; the database would then no longer guarantee the rule.

**The "Exact edits" below are the first version.** Section 10 lists what was corrected or added while applying them and after the two critics. Where they differ, section 10 and the edited files win.

### Exact edits: specification

`docs/spec/02-requirements.md`

| Line | Old | New |
|---|---|---|
| 50 (FR-09) | `When a visitor submits sign-up with a name, email address, password, optional phone number and the "I am 18 or older" confirmation that pass the field rules, the system shall create a customer account with status Unconfirmed and send an email-confirmation link.` | `When a visitor submits sign-up with a name, email address, optional phone number and the "I am 18 or older" confirmation that pass the field rules, the system shall create a customer account with status Unconfirmed and no password, and send an email-confirmation link. An Unconfirmed account shall never hold a password or a session. (Changed by CR-2.)` |
| 52 (FR-11) | `If a sign-up email address matches an existing account regardless of letter case, then the system shall not create an account and shall show "An account with this email already exists. Sign in or reset your password."` | `If a sign-up email address matches an Active customer account or a staff account regardless of letter case, then the system shall not create an account and shall show "An account with this email already exists. Sign in or reset your password." If it matches an Unconfirmed customer account, the system shall replace that account's name, phone number and 18+ confirmation with the new ones, send a new link under FR-14 and answer as for a new sign-up. (Changed by CR-2.)` |
| 53 (FR-12) | `When a customer opens an unused, non-superseded email-confirmation link within 24 hours of its sending, the system shall set the account to Active.` | `When the holder of an unused, non-superseded email-confirmation link sets a valid password through it within 24 hours of its sending, the system shall store the password, use up the link and set the account to Active. Opening the link alone shall change nothing. (Changed by CR-2.)` |
| 55 (FR-14) | `When an Unconfirmed customer requests a new confirmation email, the system shall send a new link and invalidate all earlier links for that account.` | `When a new confirmation email is requested for an Unconfirmed account (with an earlier link, by signing up again, or by asking for a password reset), the system shall send a new link and invalidate all earlier links for that account. (Changed by CR-2.)` |
| 56 (FR-15) | `an Active or Unconfirmed customer account or an Active staff account` | `an Active customer account or an Active staff account` |
| 58 (FR-17) | `(password reset or staff set-password)` | `(sign-up, password reset or staff set-password)` |
| 61 (FR-20) | `for an Active account, send a single-use reset link valid for 60 minutes.` | `for an Active account, send a single-use reset link valid for 60 minutes, or, for an Unconfirmed customer account, a new confirmation link under FR-14. (Changed by CR-2.)` |
| 62 (FR-21) | `replace the password, invalidate the link and end all of that user's sessions.` | `replace the password, invalidate the link, cancel any pending email change and end all of that user's sessions. (Changed by CR-2.)` |
| 66 (FR-25) | `store the new password and end their other sessions.` | `store the new password, cancel any pending email change and end their other sessions. (Changed by CR-2.)` |
| 75 (FR-30) | `If an Unconfirmed customer requests a booking or waitlist place, then the system shall refuse it and offer to resend the confirmation email.` | `If someone whose account is Unconfirmed wants to book or join a waitlist, then the system shall ask them to sign in, refuse the sign-in under FR-16, and tell everyone on the sign-in page how to get the link that finishes a sign-up. (Changed by CR-2.)` |
| 163 (FR-89) | `7 days after its sign-up.` | `7 days after its latest sign-up (FR-11).` |
| 215 (RULE-19) | `A customer must confirm their email address before booking or joining a waitlist;` | `A customer must confirm their email address, by choosing a password through the emailed link, before signing in, booking or joining a waitlist;` |
| 234 (NFR-12) | `password-reset and confirmation-email requests limited to 5 per email address per hour` | `password-reset requests limited to 5 per email address per hour; confirmation emails, sign-ups included, limited to 5 per mailbox per hour, where the part of the address from a "+" to the "@" is ignored for counting (CR-2)` |

`docs/spec/03-roles-permissions.md`

| Line | Old | New |
|---|---|---|
| 7 | `An Unconfirmed customer can sign in but can't book or join waitlists (RULE-19).` | `Someone who has signed up but not yet chosen a password through the emailed link can't sign in (RULE-19).` |
| 19 | `\| Customer account × confirm email / resend link \| ✓ (link holder) \| own \| — \| — \| FR-12..14 \|` | `\| Customer account × choose the first password by email link \| ✓ (link holder) \| ✓ (link holder) \| ✓ (link holder) \| ✓ (link holder) \| FR-12 \|` and a second row `\| Customer account × ask for a new link with an old one \| ✓ (link holder) \| ✓ (link holder) \| — \| — \| FR-13, FR-14 \|` |

(`\|` stands for a plain `|` in the file, here and below. Whoever is signed in may use a link, as with every password link today; the link is the proof.)

`docs/spec/04-user-stories.md`, lines 366–367. Old:
```
- Name, email, password (15–64), optional phone, 18+ confirmation; account starts Unconfirmed; duplicate email refused.
  - Eve signs up → Unconfirmed, confirmation email sent.
```
New:
```
- Name, email, optional phone, 18+ confirmation; account starts Unconfirmed, without a password; the address of a confirmed account is refused; signing up again with an unconfirmed address replaces the first sign-up.
  - Eve signs up → Unconfirmed, email with a link to choose a password.
```
Lines 371–382 (AC-15.1, AC-15.3, AC-15.4). Old:
```gherkin
AC-15.1  Given no account exists for eve@example.com
         When Eve signs up with name "Eve Novak", eve@example.com, a valid 16-character password, no phone, and confirms she is 18 or older
         Then her account exists with status Unconfirmed
         And she receives an email-confirmation link valid for 24 hours
```
```gherkin
         When they enter "eve@example" as email, a 14-character password and phone "abc"
```
```gherkin
AC-15.4  Given Ana has an account with ana@example.com
```
New:
```gherkin
AC-15.1  Given no account exists for eve@example.com
         When Eve signs up with name "Eve Novak", eve@example.com, no phone, and confirms she is 18 or older
         Then her account exists with status Unconfirmed and has no password
         And she receives a link, valid for 24 hours, to choose one
```
```gherkin
         When they enter no name, "eve@example" as email and phone "abc"
```
```gherkin
AC-15.4  Given Ana has an Active account with ana@example.com
```
After line 386 (AC-15.5), new:
```gherkin
AC-15.6  Given someone signed up with eve@example.com and never used the link
         When Eve signs up with the same address
         Then she sees the same result as for a new sign-up and one account exists, with the details she entered
         And she receives a new link and the earlier link no longer works
```
Lines 393–405 (AC-16.1 to AC-16.4). Old: the four criteria as they stand. New:
```gherkin
AC-16.1  Given Eve's confirmation link was sent 23 hours and 59 minutes ago
         When she opens it and chooses a valid password
         Then her account is Active and she is told that her account is ready
         And she can sign in with that password
AC-16.2  Given Eve's confirmation link was sent 24 hours and 1 minute ago
         When she opens it
         Then her account stays Unconfirmed and she is offered a new link
AC-16.3  Given Eve asked for a second confirmation email
         When she opens the first link
         Then she is told the link has been replaced
         And the second link lets her choose a password
AC-16.4  Given Eve has already chosen a password through her link
         When she opens the same link again
         Then she is told that her account is ready and offered to sign in
AC-16.5  Given a stranger signed up with ana@example.com, for which no account existed
         When the link is opened, by Ana or by a mail scanner, and no password is set
         Then the account stays Unconfirmed
         And every sign-in for ana@example.com is refused with "Email or password is incorrect"
         When Ana then chooses a password through the link
         Then only that password signs in
AC-16.6  Given Eve signed up and has not used her link
         When she asks for a password reset for eve@example.com
         Then she sees the same message as in AC-06.1
         And she receives a new link, valid for 24 hours, to choose her password
```
Lines 439–441 (AC-18.3). Old:
```gherkin
AC-18.3  Given Eve is signed in with an Unconfirmed account
         When she books "Pinch pots"
         Then it is refused with "Confirm your email address to book" and an option to resend the link
```
New:
```gherkin
AC-18.3  Given Eve signed up and has not used her link
         When she chooses to book "Pinch pots"
         Then she is asked to sign in, and the page says "Just signed up? Use the link in our email to choose a password."
         And she can ask for a new link there, and holds no booking for "Pinch pots"
```
Lines 657–659 (AC-26.7). Old:
```gherkin
AC-26.7  Given Eve is signed in with an Unconfirmed account and "Pinch pots" is full
         When she asks to join its waitlist
         Then it is refused with "Confirm your email address to join the waitlist"
```
New:
```gherkin
AC-26.7  Given Eve signed up and has not used her link, and "Pinch pots" is full
         When she asks to join its waitlist
         Then she is asked to sign in, as in AC-18.3, and holds no Waiting entry for "Pinch pots"
```
`docs/spec/SRS.md`

| Line | Old | New |
|---|---|---|
| 7 | `1.2 for change request CR-1 · 2026-12-22; before it 1.1 for A1` | `1.3 for change request CR-2 · {date of the edit}; before it 1.2 for CR-1 · 2026-12-22 and 1.1 for A1` |
| 73 | `Unconfirmed (signed up, email not confirmed; can sign in, can't book)` | `Unconfirmed (signed up, no password chosen yet through the emailed link; can't sign in)` |
| 73 | `(Unconfirmed account removed after 7 days)` | `(Unconfirmed account removed 7 days after its latest sign-up)` |
| 240 | `7 days after sign-up` | `7 days after the latest sign-up` |
| 314 | `Counts (after CR-1):` and `189 AC` | `Counts (after CR-2):` and `192 AC` |

Files no approval covers, changed in the same commit:

| File, line | Old | New |
|---|---|---|
| `05-workflows.md`, 112 | `Unconfirmed --> Active: email link used within 24 h (FR-12)` | `Unconfirmed --> Active: password chosen through the email link within 24 h (FR-12)` |
| `05-workflows.md`, 113 | `7 days after sign-up (FR-89)` | `7 days after the latest sign-up (FR-89)` |
| `05-workflows.md`, 125 | `Field rules; email unused; 18+ confirmed` | `Field rules; email unused or itself Unconfirmed (then replaced, FR-11); 18+ confirmed` |
| `05-workflows.md`, 126 | `Link unused, not superseded, ≤ 24 h old \| Can book and join waitlists` | `Link unused, not superseded, ≤ 24 h old; password rules \| Can sign in, book and join waitlists` |
| `05-workflows.md`, 127 | `7 days since sign-up` | `7 days since the latest sign-up` |
| `06-screens.md`, 9 | `Name, email, password, optional phone` | `Name, email, optional phone` |
| `06-screens.md`, 11 | `customer (link holder) \| US-16, US-18, US-26 \| Result of a confirmation link (confirmed, expired, superseded, already confirmed) and "send a new link".` | `customer (link holder) \| US-34 \| Confirms a new email address from an emailed link.` |
| `06-screens.md`, 13 | `US-01, US-03, US-06 \| Set a new password from a reset link or a staff set-password link; expired and used link states.` | `US-01, US-03, US-06, US-16 \| Set a password from a sign-up, reset or staff set-password link; expired, replaced and used link states, and "send a new link" for sign-up.` |
| `assumptions.md`, 11 | `Sign-up collects name, email and password, plus an optional phone number` | `Sign-up collects name and email, plus an optional phone number` |
| `assumptions.md`, 11 | `A customer confirms their email address before their first booking.` | `A customer confirms their email address by choosing a password through the emailed link, before the first sign-in (CR-2).` |
| `CHANGELOG.md` | (new section) | `## CR-2` with one row per changed id of this proposal |

### Exact edits: contract (`docs/design/api/openapi.yaml`)

`signUp`, lines 128–132 and 136. Old:
```yaml
      summary: Create a customer account (status Unconfirmed) and send a confirmation link
      description: >-
        Field rules per 02-requirements.md. Duplicate email in any letter case, customer or staff, answers
        409 email-in-use with the FR-11 message (ASSUMPTION-19 accepts that this reveals registration).
        Does not start a session.
```
```yaml
      x-requirements: [FR-09, FR-10, FR-11, FR-22, NFR-10, NFR-23]
```
New:
```yaml
      summary: Create a customer account (status Unconfirmed, no password) and send a confirmation link
      description: >-
        Field rules per 02-requirements.md. The password is chosen later, through the link
        (setPasswordWithLink, FR-12). An address in any letter case that belongs to an Active customer or to
        staff answers 409 email-in-use with the FR-11 message (ASSUMPTION-19 accepts that this reveals
        registration). An address that is itself Unconfirmed answers 201 like a new one: the details are
        replaced and a new link is sent. At most 5 confirmation emails per mailbox per hour (NFR-12); over
        the limit nothing is stored or sent and the answer is the same. Does not start a session. Location is
        the profile, readable after sign-in.
```
```yaml
      x-requirements: [FR-09, FR-10, FR-11, FR-14, NFR-12, NFR-23]
```
`checkLink`, lines 169–170 and 174. Old:
```yaml
        The token travels in the link's URL fragment and is posted here, so it never appears in a URL that
        reaches a server log (ADR-004). Unknown tokens answer state INVALID, never 404.
```
```yaml
      x-requirements: [FR-13, FR-75, FR-21]
```
New:
```yaml
        The token travels in the link's URL fragment and is posted here, so it never appears in a URL that
        reaches a server log (ADR-004). Unknown tokens answer state INVALID, never 404. Every CONFIRM_EMAIL
        link of an account that is already Active answers USED (AC-16.4). Checking changes nothing.
```
```yaml
      x-requirements: [FR-12, FR-13, FR-75, FR-21]
```
`confirmEmail`, lines 198–203 and 207. Old:
```yaml
      summary: Use an email-confirmation link (sign-up or email change)
      description: >-
        CONFIRM_EMAIL sets an Unconfirmed account to Active (FR-12); CHANGE_EMAIL replaces the email address
        (FR-24, Should). Expired, used or superseded links answer 422 with type link-expired, link-used or
        link-superseded (FR-13); a link for an already confirmed account answers 200 ALREADY_CONFIRMED
        (AC-16.4). Confirmation counts as account activity (RULE-17).
```
```yaml
      x-requirements: [FR-12, FR-13, FR-24]
```
New:
```yaml
      summary: Use an email-change link
      description: >-
        CHANGE_EMAIL replaces the email address (FR-24, Should). Expired, used or superseded links answer 422
        with type link-expired, link-used or link-superseded. A sign-up link (CONFIRM_EMAIL) answers 422
        link-invalid here: it needs a password and goes to setPasswordWithLink (FR-12). The web app calls this
        only when the person presses the button, never on page load.
```
```yaml
      x-requirements: [FR-24]
```
`resendEmailConfirmation`, lines 238–249. Old:
```yaml
      description: >-
        Either a signed-in Unconfirmed customer (no body needed) or the holder of an expired or superseded
        confirmation token. Always answers 202 with the same body; at most 5 per address per hour
        (NFR-12), excess requests send nothing.
      security:
        - {}
        - sessionCookie: []
      x-roles: [VISITOR, CUSTOMER]
      x-ownership: the caller's own Unconfirmed account, or the account of the posted token
      x-requirements: [FR-13, FR-14, NFR-12]
      requestBody:
        required: false
```
New:
```yaml
      description: >-
        For the holder of an expired or superseded confirmation token. Always answers 202 with the same body;
        at most 5 confirmation emails per mailbox per hour, sign-ups included (NFR-12); excess requests send
        nothing. Without a token, sign up again or ask for a password reset.
      security: []
      x-roles: [VISITOR, CUSTOMER]
      x-ownership: the account of the posted token
      x-requirements: [FR-13, FR-14, NFR-12]
      requestBody:
        required: true
```
`requestPasswordReset`, lines 273 and 282. Old:
```yaml
      x-requirements: [FR-20, NFR-12]
```
```yaml
          description: Accepted; a 60-minute link is sent only to an Active account
```
New:
```yaml
      x-requirements: [FR-14, FR-20, NFR-12]
```
```yaml
          description: >-
            Accepted; an Active account gets a 60-minute reset link, an Unconfirmed customer a new 24-hour
            sign-up link (AC-16.6), anyone else nothing
```
`setPasswordWithLink`, lines 293–296 and 303. Old:
```yaml
      summary: Set a password through a reset link or a staff set-password link
      description: >-
        RESET_PASSWORD replaces the password, consumes the link and ends all of the account's sessions
        (FR-21). SET_PASSWORD activates an Invited staff account (FR-75). Password rules per FR-22 (15 to 64
```
```yaml
      x-requirements: [FR-17, FR-21, FR-22, FR-75, NFR-10]
```
New (the rest of the description stays):
```yaml
      summary: Set a password through a sign-up link, a reset link or a staff set-password link
      description: >-
        CONFIRM_EMAIL sets the first password of an Unconfirmed customer and makes the account Active
        (FR-12; counts as activity, RULE-17). RESET_PASSWORD replaces the password, consumes the link, cancels
        a pending email change and ends all of the account's sessions (FR-21). SET_PASSWORD activates an
        Invited staff account (FR-75). Password rules per FR-22 (15 to 64
```
```yaml
      x-requirements: [FR-12, FR-13, FR-17, FR-21, FR-22, FR-75, NFR-10]
```
Smaller edits:

| Line | Old | New |
|---|---|---|
| 327 (`changePassword`) | `(ends their other sessions)` | `(ends their other sessions and cancels a pending email change)` |
| 623 (`createMyBooking`) | `403 email-not-confirmed (FR-30); 409 already-booked` | `409 already-booked` |
| 722 (`joinWaitlist`) | `Refusals: 403 email-not-confirmed (FR-30); 409 already-booked` | `Refusals: 409 already-booked` |
| 1532–1533 (`Forbidden`) | `403 forbidden (role not allowed, FR-81; no data is returned), csrf-token (missing or invalid CSRF token), or email-not-confirmed (Unconfirmed customer booking or joining, FR-30)` | `403 forbidden (role not allowed, FR-81; no data is returned) or csrf-token (missing or invalid CSRF token)` |
| 1712 (`SignUpRequest`) | `required: [name, email, password, adultConfirmed]` | `required: [name, email, adultConfirmed]` |
| 1718–1719 (`SignUpRequest`) | `password:` and its `$ref: '#/components/schemas/NewPassword'` | (both lines removed) |
| 1729 (`SignUpResponse`) | `required: [id, status]` | `required: [status]` |
| 1731–1733 (`SignUpResponse`) | `id:` with its `type` and `format` | (three lines removed) |
| 1767 (`EmailConfirmationResponse.purpose`) | `enum: [CONFIRM_EMAIL, CHANGE_EMAIL]` | `enum: [CHANGE_EMAIL]` |
| 1770 (`ResendConfirmationRequest`) | `additionalProperties: false` | the same, then `required: [token]` |
| 2604 (`ProblemDetail.type`) | `wrong-password, email-not-confirmed. Booking:` | `wrong-password. Booking:` |
| 4 | `version: 0.2.0` | `version: 0.3.0` |

New lines after line 20 (the last sentence only if D2 is accepted):
```yaml
    0.3.0 (change proposal 2, CR-2) BREAKING for older clients: signUp takes no password (sending one answers
    400) and returns no id, setPasswordWithLink also finishes a sign-up, confirmEmail is for email changes
    only, resendEmailConfirmation needs a token, email-not-confirmed is gone. Additive: listStaffClasses
    filters by teacherId, StaffClassListItem gains priceUsd.
```
**Compatible:** no. The only client is our own web app and nothing is live, so `/api/v1` stays (as in change proposal 1, D3).

### Exact edits: architecture, data model, ADRs

`docs/design/architecture.md`

| Line | Old | New |
|---|---|---|
| 146 | ``An Unconfirmed customer has `ROLE_CUSTOMER`, so they can view `/me`. Booking and joining check status ACTIVE in the service and answer 403 `email-not-confirmed` (FR-30).`` | ``An Unconfirmed customer has no password and no session (FR-09, `ck_accounts_password_presence`), so every signed-in customer is Active. The booking transaction still checks status ACTIVE (§5).`` |
| 171 | ``not Active → 403 `email-not-confirmed` (self) or 422`` | ``not Active → 401 `session-ended` (self) or 422`` |
| 252 (S-3) | `superseded by newer, 24 h / 60 min / 72 h;` | `superseded by newer, 24 h / 60 min / 72 h; opening a link changes nothing until its form or button is used, so a mail scanner can't use it up; setting or changing a password cancels a pending email change;` |
| 263 (I-3) | `Same reset and resend answer;` | `Same reset and resend answer; same sign-up answer for a new and an unconfirmed address;` |
| 331 | ``(201 / 400 / 409 `email-in-use`)`` | ``(201 / 400 / 409 `email-in-use`; a repeated sign-up replaces an Unconfirmed one)`` |
| 332 (FR-12) | `POST /auth/email-confirmations` | `POST /auth/password-sets` (CONFIRM_EMAIL) |
| 333 (FR-13) | `POST /auth/email-confirmations` (422) | `POST /auth/password-sets` (422) |
| 334 (FR-14) | `POST /auth/email-confirmations/resend` | the same, then `POST /auth/sign-up` and `POST /auth/password-resets` |
| 338 (FR-20) | `POST /auth/password-resets` | the same, then `(an Unconfirmed customer gets a new sign-up link)` |
| 348 (FR-30) | ``booking \| → 403 `email-not-confirmed`; resend via `POST /auth/email-confirmations/resend` `` | ``auth, UI \| `POST /auth/login` → 401; sign-in page note; new link via `POST /auth/password-resets` `` |
| 439 (OI-5) | `Customers sign in after confirming. NFR-20's ≤ 5 min journey should still hold \| Low \| ux-designer confirms the flow; signing in automatically after sign-up is an additive change` | `Settled by CR-2: customers choose a password through the emailed link, then sign in \| Low \| None` |

§9.2, new row after line 253:
```
| S-5 | Sign-up | Account pre-hijacking: a stranger signs up with someone else's address and keeps access after the link is opened (by the owner or by a mail scanner), or blocks the address (S) | M | No password, session or pending change exists before the mailbox is proven (CHECK in the database); the password is chosen through the emailed link; a repeated sign-up or a reset request sends the owner a new link; at most 5 confirmation emails per mailbox per hour | FR-09, FR-11, FR-12, FR-14, NFR-12; AC-15.6, AC-16.5, AC-16.6; ADR-004, ADR-007 |
```
§9.3, new row after line 280:
```
| Someone who completes a sign-up link they didn't ask for can get the name and phone number a stranger typed (CR-2) | They hold the only password and can correct both (US-25); the email says to ignore it if they didn't sign up | Studio owner |
```
`docs/design/data-model.md`

| Line | Old | New |
|---|---|---|
| 103 | ``null only when status in (`INVITED`,`DEACTIVATED`)`` | ``null exactly when status in (`UNCONFIRMED`,`INVITED`,`DEACTIVATED`)`` |
| 104 | `18+ checkbox time (FR-09)` | `18+ checkbox time of the latest sign-up (FR-09, FR-11); the 7 days of FR-89 count from it` |
| 112 | `` `created_at` of a customer = sign-up time (FR-89) `` | `` `created_at` of a customer = first sign-up `` |
| 295 | `unconfirmed after 7 days (FR-89)` | `unconfirmed 7 days after the latest sign-up (FR-89)` |

New migration row after line 280:
```
| 2 | `V…__unconfirmed_accounts_have_no_password.sql` | `ck_accounts_password_presence` made exact (CR-2); clears the password of unconfirmed test accounts. X-db-destructive |
```
`docs/design/adr/ADR-004-accounts-and-staff-invites.md`

| Line | Old | New |
|---|---|---|
| 12 | `customers who sign themselves up and confirm their email (Unconfirmed → Active);` | `customers who sign themselves up and choose a password through the emailed link (Unconfirmed → Active; changed by CR-2);` |
| 30 | `(AC-01.3, AC-06.4, AC-06.5, AC-16.2..16.4).` | the same, then `It changes nothing.` |
| 38 | `Active or Unconfirmed customers and Active staff.` | `Active customers and Active staff.` |

New bullet after line 29:
```
   - Setting a password by link and changing it while signed in both supersede the account's open `CHANGE_EMAIL` links, so a change that a stranger started can't be confirmed afterwards (change proposal 2; built in 4b).
```
New point after line 38:
```
8. **No credential before the mailbox is proven (CR-2).** An Unconfirmed account has no password hash; a CHECK enforces it. The `CONFIRM_EMAIL` link opens the set-password form, and `password-sets` stores the hash and activates the account in one transaction. No emailed link takes effect on page load, because mail scanners may open it. A new sign-up for an Unconfirmed address replaces its details and link under the account row lock. Rejected: keeping the password from sign-up and asking for it again on the confirm page (still stores a stranger's password, and the owner needs this flow anyway); a "Confirm" button alone (people press it); a "this wasn't me" link (depends on the person reading it). Source: OWASP Email Validation and Verification Cheat Sheet, "Prevent Account Pre-Hijacking".
```
`docs/design/adr/ADR-007-abuse-limits-in-memory.md`

| Line | Old | New |
|---|---|---|
| 20 | `(RESET_PASSWORD or SET_PASSWORD)` | `(CONFIRM_EMAIL, RESET_PASSWORD or SET_PASSWORD)` |
| 22 | `Link requests per email: 5 per hour for reset and for confirmation, counted separately.` | `Reset requests: 5 per address per hour. Confirmation emails, sign-ups included: 5 per mailbox per hour; the key drops the part from "+" to "@" (CR-2), the stored address keeps it.` |
| after 22, plain correction | — | `Sign-ups and resends: 30 per IP per 15 min each, counted apart from sign-in (as built in 2a). Every per-IP key uses the first 64 bits of an IPv6 address, because one client can use a whole /64.` |

The last row can go in with 2a. ADR files aren't covered by an approval, and the text describes limits that NFR-12 and the contract already ask for.

### Exact edits: pages

`SCR-03-sign-up.md` (also settles D6; "as built" where marked)

| Line | Old | New |
|---|---|---|
| 7 | `You'll confirm your email next.` | `We'll email you a link to choose your password.` |
| 10 | (the Password line of the wireframe) | (removed) |
| 18 | ``checkbox, password field with a real "Show password" toggle button (`aria-pressed`), primary button.`` | `checkbox, primary button. The terms and privacy links open in a new tab and say so (as built).` |
| 24 | `` `type="email"`, `autocomplete="email"` `` | `` text with `inputmode="email"`, `autocomplete="email"` (as built) `` |
| 25 | (the Password row) | (removed) |
| 32 | `"We've sent a link to eve@example.com. It works for 24 hours." [Send the link again] and link to the schedule; user is signed in as Unconfirmed` | `"We've sent a link to eve@example.com. Open it to choose your password. It works for 24 hours. Nothing arrived? Check your spam folder." [Send it again] (repeats the sign-up; "If nothing arrives in a few minutes, try again in an hour.", status message) and a link to the schedule. **The person is not signed in** (dev-plan OI-5)` |
| 43 | `Show-password toggle announces state; ` | (removed) |

`SCR-04-sign-in.md`, line 29. Old: `Limit: a customer who hasn't confirmed their email gets no reset link (FR-20), so they still have to wait; the message stays the same for everyone, so it reveals nothing.` New: `The message is the same for everyone, so it reveals nothing.`
New line after line 10 (wireframe):
```
 Just signed up? Use the link in our email to choose a password. No email? Ask for a new link (to SCR-06)
```
`SCR-05-confirm-email.md`: the whole file becomes (built in 4b):
```
# SCR-05 Confirm a new email address
**Pattern:** Auth. **Route:** `/confirm-email#token=…`. **Roles:** link holder. **Stories:** US-34 (AC-34.2). Shell: G1. Sign-up links open SCR-07 (CR-2).
## Before
Heading "Confirm your new email address", text "You'll sign in with this address from now on." and the button [Confirm this address]. Loading the page only checks the link and changes nothing: mail scanners open links too.
## Outcomes
| Outcome | Heading | Body | Action |
|---|---|---|---|
| Email changed | "Your new email address is confirmed" | "Sign in with it from now on." | [Go to my account], or [Sign in] |
| Expired | "This link has expired" | "Confirmation links work for 24 hours. Your old address still works." | [Go to my account], or [Sign in] |
| Used, replaced or cancelled | "This link no longer works" | "If you asked for a newer link, use the latest email." | [Go to my account], or [Sign in] |
| Invalid | "We can't use this link" | "It may be incomplete. Open the link in the email again." | [Go to my account], or [Sign in] |
## States
Loading: "Checking your link…" (`aria-busy`); error (network): "We couldn't check your link. Try again." [Try again]. Heading is the `h1`; focus goes to it.
## Responsive / A11y
Centred card ≤ 560 px; the outcome is stated in text only; the heading is unique per state for the page title.
```
`SCR-06-forgot-password.md`, line 12. Old: ``Email (`type="email"`, `autocomplete="email"`)``. New: ``Email (text with `inputmode="email"`, `autocomplete="email"`, as built)``. Line 16: `Always the same result (AC-06.1/06.2)` becomes `Always the same result (AC-06.1/06.2; someone who hasn't finished signing up gets a new sign-up link instead, AC-16.6, and the page doesn't say so)`.

`SCR-07-set-password.md`

| Line | Old | New |
|---|---|---|
| 2 | `US-06 (AC-06.3..06.7).` | `US-06 (AC-06.3..06.7), US-16 (AC-16.1..16.6).` |
| 6 | `(staff invite: "Welcome. Choose a password to finish setting up your account.")` | `(staff invite and sign-up: "Welcome. Choose a password to finish setting up your account."; sign-up adds "Didn't sign up? Close this page. Nothing happens until a password is set.")` |
| 17 | `staff first time: "Your account is ready." [Sign in] (AC-03.2).` | `staff first time and sign-up: "Your account is ready." [Sign in] (AC-03.2, AC-16.1); after a sign-up that began on a class page in this browser, Sign in returns to that class (FR-19).` |
| 20 | `Reset links work for 60 minutes." [Ask for a new link] (SCR-06).` | the same, then `Sign-up: "This link has expired. Sign-up links work for 24 hours." [Send a new link] (result inline as a status message: "We've sent a new link to the address the old one went to. It works for 24 hours.").` |
| 21 | `[Ask for a new link] [Go to sign in].` | the same, then `Sign-up (AC-16.4): "Your account is ready. You've already chosen a password." [Sign in], with the link "Forgot your password?".` |
| 22 | `Use the most recent email."` | the same, then `Sign-up adds [Send a new link].` |

`SCR-02-class-details.md`: line 27 (the "Customer, Unconfirmed" row) is removed. Line 45: `Unconfirmed "Confirm your email address to join the waitlist" (AC-26.7); ` is removed.

`navigation.md`

| Line | Old | New |
|---|---|---|
| 15 | `Confirm email (SCR-05)` | `Confirm a new email address (SCR-05), from 4b` |
| 17 | `Set password (SCR-07), used by customers and staff` | `Set password (SCR-07): sign-up, reset and staff invitation` |
| 39 | (the "Unconfirmed customer" banner line) | (removed) |

### Exact edits: plan and scope

`docs/design/slice-scope.yaml`: line 11, `AC-17.3, AC-06.7],` becomes `AC-17.3, AC-06.7, AC-15.6, AC-16.5, AC-16.6],`. Line 12, `[signUp, confirmEmail, resendEmailConfirmation]` becomes `[signUp, resendEmailConfirmation]`. Line 26, `[requestEmailChange, changePassword]` becomes `[requestEmailChange, changePassword, confirmEmail]`.

`docs/design/dev-plan.md`

| Line | Old | New |
|---|---|---|
| 5 | `189 ACs` | `192 ACs` |
| 17 | `\| 43 \| 10 \| 1 V + R v1 \|` | `\| 46 \| 9 \| 2 V + R v1 \|` |
| 19 | `\| 27 \| 6 \| 1 V \|` | `\| 27 \| 7 \| 1 V \|` |
| 20 | `**189**`; `**11 V + 3 R**` | `**192**`; `**12 V + 3 R**` |
| 324 | `plus AC-06.7 (17).` | `plus AC-06.7 (17). CR-2 adds AC-15.6, AC-16.5 and AC-16.6 in 2a-fix (20).` |
| 325 | ``**Endpoints (3):** `signUp`, `confirmEmail` (CONFIRM_EMAIL), `resendEmailConfirmation`.`` | ``**Endpoints (2 after CR-2):** `signUp`, `resendEmailConfirmation`. `confirmEmail` was built here for sign-up and moves to 4b.`` |
| 335 | `After confirming, SCR-05 offers "Sign in"` | `After choosing a password, SCR-07 offers "Sign in"` |
| 353 | `not confirmed (with resend); ` | (removed) |
| 499 | ``**Endpoints (2):** `requestEmailChange`, `changePassword`. `confirmEmail` gains CHANGE_EMAIL.`` | ``**Endpoints (3):** `requestEmailChange`, `changePassword`, `confirmEmail` (CHANGE_EMAIL, with SCR-05 and its button).`` |
| 510 | `AC-39.4: unconfirmed deleted on day 7.` | ``AC-39.4: unconfirmed deleted on day 7, counted from the latest sign-up (`adult_confirmed_at`).`` |
| 532 | `(167 of 167 Must ACs)` | `(170 of 170 Must ACs)` |
| 562 | `SCR-05 offers "Sign in" with the return path; additive auto sign-in only if asked at A2` | `SCR-07 offers "Sign in" with the return path (CR-2)` |
| 584 | `167/167` | `170/170` |
| 590 | `189 assigned`; `2a 17`; `Must ACs: 167` | `192 assigned`; `2a 20`; `Must ACs: 170` |
| 591 | `2a 3`; `4b 2` | `2a 2`; `4b 3` |
| 592 | `2b (bookings,` | `2a-fix (unconfirmed accounts have no password), 2b (bookings,` |

New after line 53:
```
**Change proposal 2 (with CR-2):** about +1.1 sessions (0.6 to 2.1; judgement ⚠️), one review pass included (change-proposal-2.md §8). So about 19.9 becomes about 21.0 expected sessions, inside the 16–22 accepted at A2. The work is placed in 2a-fix, 2c and 4b.
```
New section after line 346:
```
### 2a-fix: change proposal 2, in the same pull request as 2a (≈ 0.6 session, plus ≈ 0.1 for its review pass)
Built on the 2a branch, started only after CR-2, A1, A2 and X-db-destructive are recorded. `increment` stays `2a`. 2a, the contract edit and its code merge in one pull request; 2b starts after it. Code and tests: change-proposal-2.md §2 (D1), §6 (D5) and §10.
```
The full section, with the reason for one pull request and the table of 2a's review findings, is in dev-plan.md §6.
New bullet after line 521 (4b):
```
- Change proposal 2: setting or changing a password supersedes open CHANGE_EMAIL links (FR-21, FR-25). Test: a change asked for before a reset answers 422 link-superseded afterwards, and the address stays.
```

### Code
**What 2a built and what happens to it**

| Built in 2a | Afterwards |
|---|---|
| Sign-up endpoint, field rules, per-IP limit, privacy links, email input, "Check your email" | Kept; the password field goes |
| `EmailConfirmations.sendLink`, `resend` and the hourly limit | Kept; the session route of resend goes, and the limit also counts sign-ups |
| `EmailConfirmations.confirm`, `confirmEmail` endpoint, `Account.confirmEmail` | Removed; `PasswordLinks.setPassword` takes over. 4b builds the email-change part, with the history as a start |
| SCR-05 page and store | Its new-link and return-to-class parts move to SCR-07; the rest waits for 4b |
| Unconfirmed banner (`confirm-banner.ts`) and `isUnconfirmed` | Removed |
| Customer sign-in, account menu, return path, legal pages | Unchanged |

- **Backend:**
  - The migration above. `Account.unconfirmedCustomer` takes no password; new `Account.signUpAgain(name, phone, now)` and `Account.activateCustomer(hash, now)`; `phone` and `adultConfirmedAt` become updatable; `maySignIn` is true for Active accounts only. `AccountCredentials` already compares a dummy hash when there is none.
  - `CustomerSignUps`: judge the address without a lock; taken → 409; Unconfirmed → lock that row, then replace and issue a link; none → create (ADR-004 point 9). If two first sign-ups race, the loser of the unique index runs once more in a new transaction and then replaces.
  - `PasswordLinks`: CONFIRM_EMAIL activates; `isDead` and `check` learn the "already Active → USED" rule; the event that ends a sign-in lock is published as for the other links.
  - `PasswordResets`: an Unconfirmed customer gets the sign-up link. It stays on the background thread, so timing reveals nothing.
  - `AbuseLimiter`: the two counts for confirmation emails, behind the port `ConfirmationEmailLimit` that `accounts` declares (ADR-007). The limit is configurable, because the E2E helpers sign up many `name+id@example.com` addresses; the gate stack raises it, as it does for the other limits.
  - `EmailRenderer.confirmEmail`: link to `/set-password`, and "Someone used this address to sign up at {studio}. Choose a password to finish: … This link works for 24 hours and can be used once. If it wasn't you, ignore this email: nobody can use the account without this link." It doesn't mention deletion until 4b.
- **Frontend:** `sign-up-page`, `set-password-page` and `-store`, `sign-in-page`; generated client; privacy notice checked against the new flow.
- **Helpers:** `e2e/support/customers.ts`, `TestAccounts`, `screen-reader/tests/accounts.spec.ts`, `lighthouserc.json` (`/confirm-email` out).

### Tests
- `SignUpIT`: AC-15.1 (no hash stored), a `password` property answers 400, AC-15.4 for Active customer and staff, AC-15.6; 8 sign-ups at once give one account and one usable link.
- NFR-12: the sixth confirmation email at 59:59 after the first isn't sent, across sign-up, repeat, resend and reset request; at 60:00 it is. The answer is the same and nothing is stored. The "+" variants share one count and never block the plain address; `ana+1@` and `ana+2@` are still two accounts. The full list, with the parallel test at the limit, is in dev-plan.md §6 (2a).
- `EmailConfirmationIT` becomes the test of AC-16.1 to 16.4 through `password-sets` (24 h − 1 s, 24 h, 24 h + 1 s); a refused password doesn't use up the link.
- **AC-16.5** in `CustomerSignInIT`, and one E2E run: a second browser loads the link with JavaScript on and does nothing, as a scanner would. The account stays Unconfirmed and the link still works. The stranger is refused before and after Ana sets her password.
- **AC-16.6** in `PasswordResetIT`; the answer and its timing path are the same for unknown, Unconfirmed and Active addresses.
- `ConfirmTokenSingleUseConcurrencyIT` through `password-sets`; a repeated sign-up racing the use of the link leaves either the old account Active and a 409, or a replaced link.
- `AccountsSchemaIT`: the database refuses an Unconfirmed account with a password and an Active one without. Migration test with an Unconfirmed row that has a password.
- `AuthorizationNegativeIT`, `LogPiiIT`, `ContractConformanceIT`; page specs; axe states, visual baselines (sign-up, set-password) and the NVDA run.
- With the plain fix in 2a: `AbuseLimiterTest`, two addresses in one IPv6 /64 share a limit, two /64s don't.

---

## 3. D2. Teacher filter and price in the staff class list

**Source:** OI-G1; `.factory/reports/product-owner-1b.md`, question 2. **Type:** design change, A2. No requirement changes: FR-57 asks for none of these. Staff get less than the approved picture showed, so it is also listed in CR-2.

**Problem.** The approved SCR-11 shows search, two filters, sorting and the price. The approved contract offers none of them.

| Option | For | Against |
|---|---|---|
| A. Build everything SCR-11 shows | Matches the picture | Search and free sorting need more queries, indexes and tests, for about 15 classes a week |
| **B. Teacher filter and price; drop the rest (recommended)** | "See classes" in the refusal to deactivate a teacher can show just that teacher's classes. An index for it exists (`ix_classes_teacher_id_start_at`) | Staff page through the list to find a title |
| C. Drop all of it | No work | "See classes" keeps opening everyone's classes |

**When:** 2c, when staff start opening rosters from this list. **Compatible:** yes, only additions.

`openapi.yaml`, `listStaffClasses`, line 818. Old:
```yaml
        that started within the last 30 calendar days, by start descending (FR-57, ASSUMPTION-29).
```
New:
```yaml
        that started within the last 30 calendar days, by start descending (FR-57, ASSUMPTION-29).
        teacherId narrows the list to one teacher; an id without classes gives an empty page. Fixed sort.
```
After line 827, new:
```yaml
        - name: teacherId
          in: query
          required: false
          schema:
            type: string
            format: uuid
```
`StaffClassListItem`, after line 2243, new:
```yaml
        priceUsd:
          description: For information, paid at the studio; null when the class has no price
          oneOf:
            - $ref: '#/components/schemas/MoneyUsd'
            - type: 'null'
```
`SCR-11-classes-back-office.md`

| Line | Old | New |
|---|---|---|
| 9 | `Search [____]  Teacher [All v]  Status [Any v]      (chips for active filters)` | `Teacher [All teachers v]` |
| 17 | `` `app-filter-bar` (search + 2 filters), `app-data-table` (server paging and sort by Starts) `` | `` one native select for the teacher (kept in the address as `?teacher=`), `app-data-table` (server paging, fixed order by start) `` |
| 29 | `With filters active and no match: "No classes match your filters." [Clear filters].` | `With a teacher chosen and no match: "Mira Chen has no upcoming classes." or "Mira Chen has no classes in the last 30 days." [Show all teachers].` |
| 33 | `filters collapse behind a "Filters" disclosure button with count.` | `the teacher select stays visible above the cards.` |
| 35 | `` `scope="col"`, `aria-sort`; `` and `tab and filter changes` | `` `scope="col"`; `` and `tab and teacher changes` |

New line after line 19:
```
The teacher list holds active staff (`GET /staff/teachers`). Classes of someone who has left appear under "All teachers". The tab counts follow the filter, and choosing a teacher goes to the first page. "See classes" in SCR-15 opens the list with that teacher chosen.
```
`SCR-15-staff-accounts.md`, in the refusal of AC-04.3: `/office/classes` becomes `/office/classes?teacher={id}`.
`dev-plan.md`, new line after line 391:
```
**Change proposal 2:** D2: `teacherId` filter and `priceUsd` in the staff class list, with SCR-11 and the "See classes" link.
```
The prototype `office/class-list.html` stays as it is: prototypes are frozen, the page text decides.

**Code:** two queries in `ClassRepository` with an optional teacher, `StaffClassRow`, `StaffClassListItem`, `StaffClassController`, `class-list-*`, `deactivate-staff-dialog.ts`.
**Tests:** list IT (filter in both periods, no match, malformed id 400, price set and absent, same number of statements); page spec; E2E from the refusal to the filtered list; axe and visual states; the k6 script uses the filter once.

---

## 4. D3. Wording of the screen reader check

**Source:** OI-B4; factory ADR-014 (2026-12-23). **Type:** the verification method of an approved requirement: CR-2, A1 and A2. The requirement itself, WCAG 2.2 AA, doesn't change.

| Option | Assessment |
|---|---|
| A. Leave "manual VoiceOver check" | The documents would promise something nobody does |
| **B. Name what is done and what isn't (recommended)** | True, and the same as the accessibility statement already says |
| C. Pay for testing by people who use screen readers | The best evidence, but it costs money. Can be asked for before going online |

| File, line | Old | New |
|---|---|---|
| `02-requirements.md`, 240 | `G7 + manual VoiceOver check` | `G7 + a real screen reader run by a tool: NVDA with Chromium on a hosted Windows machine, on every pull request that changes the pages; an agent reads what was spoken. Known limits, stated in the accessibility statement: not checked with VoiceOver or another screen reader, nor by a person who uses one (CR-2)` |
| `SRS.md`, 229 | `G7 + manual VoiceOver, UAT script` | `G7 + NVDA run by a tool (limits in NFR-18), UAT script` |
| `architecture.md`, 306 | `G7 axe per state + keyboard E2E; manual VoiceOver` | ``G7 axe per state + keyboard E2E; NVDA with Chromium run by a tool (`screen-reader/`), transcript read by an agent. Not covered: VoiceOver, other screen readers, a screen reader user`` |

These are all the places: a search of `docs/` finds no other approved text that names VoiceOver.
**Code and tests:** none. **Size:** in the document work.

---

## 5. D4. The privacy notice and deletion that isn't built yet

**Source:** `backend-dev-2a.md` point 3; `product-owner-1b.md`, question 3. **Type:** acceptance criterion: CR-2 and A1; the plan line needs A2.

**Problem.** AC-40.2 makes the notice state deletion periods in 2a. The jobs that delete come in 4b. US-40 says the texts "never promise more than the app does".

| Option | For | Against |
|---|---|---|
| A. Move the deletion of unconfirmed accounts (FR-89) into 2a or 2b | One of the periods becomes true | The others (24 months, 30 days for emails) still wait for 4b, so the note is needed anyway. Brings the daily job forward, about 0.2 session ⚠️. After D1 an unconfirmed account blocks nobody |
| **B. Say it in the criterion (recommended, as built)** | True today; no code | The note must be removed when 4b is done |
| C. Leave the periods out until 4b | Nothing to explain | Fails AC-40.2, and FR-91 requires them |

`docs/spec/04-user-stories.md`, new line after line 589 (AC-40.2):
```gherkin
         And while automatic deletion is not switched on, it says so and that it starts before the site opens to real customers
```
`docs/design/dev-plan.md`, new bullet with the D1 one after line 521 (4b):
```
- Change proposal 2: when the daily run works, remove "Automatic deletion isn't switched on yet" (two places) from the privacy notice, with its test and date, and add to the sign-up email that an unused sign-up is deleted after 7 days. Deletion working is a condition for going online (A4).
```
**Code:** none now. **Tests:** `content-pages.spec.ts` and the E2E test check the note.
**Legal:** the notice remains a draft that a lawyer must review before real customers use the site.

---

## 6. D5 and D6. Small points

### D5. "Small groups of up to eight"
**Source:** OI-B22. **Type:** site text; the client owns it (C-03). No A1 or A2: the text file isn't covered by an approval, and SCR-01 shows only "Small groups ...". It is listed in CR-2 so that the answer is recorded.

| Option | Assessment |
|---|---|
| A. Leave it | Untrue as soon as someone creates a class with 9 or more seats |
| **B. Drop the number (recommended)** | Always true; each class shows its seats |
| C. Limit classes to 8 seats | Changes RULE-13. The studio said 6 to 12 seats (Q-03) |

| File, line | Old | New |
|---|---|---|
| `docs/content/studio-identity.md`, 8 | `Small groups of up to eight at the wheel, a teacher at your elbow,` | `Small groups at the wheel, a teacher at your elbow,` |
| `schedule-page.html`, 5 and `schedule-page.spec.ts`, 104 | `Small groups of up to eight at the wheel,` | `Small groups at the wheel,` |

**Carried by:** 2a-fix, with new visual baselines of the schedule. The frozen prototypes keep the old sentence.

### D6. Defaults to confirm
**Source:** OI-F1 to OI-F3; dev-plan OI-5; `frontend-dev-2a.md`. **Type:** corrections of approved page texts, A2. The two extra pages are not on the approved screen list, so they are listed in CR-2.

| Question | Default, as built | Edit |
|---|---|---|
| Two tabs, "Upcoming" and "Last 30 days"? | Yes | `SCR-11`, line 37. Old: `OI-7: "Upcoming and last 30 days" is two tabs here, to meet "recent classes" in AC-11.1 without a mixed list; confirm with the owner.` New: `None. OI-7 settled (change proposal 2): two tabs.` |
| "Visit" and "Booking rules" pages? | Yes, sample content | `navigation.md`, lines 10 and 11: `*proposed, not in 06-screens` becomes `(SCR-10 layout)`. Line 30: the whole paragraph becomes `Visit and Booking rules are content pages with the SCR-10 layout (confirmed in change proposal 2).` |
| | | `architecture.md`, line 116. Old: `` `/booking-rules` and `/visit` only if Q-UX-3/4 are accepted at A2 (C-4) `` New: `` `/booking-rules`, `/visit` (C-4, accepted) `` |
| | | `brand.md`, lines 111 and 112: add `**Answered: yes (change proposal 2).**` |
| | | `06-screens.md`, line 16 (not covered by an approval): `(one layout, three pages)` becomes `(one layout, three pages; the content pages Visit and Booking rules use it too)` |
| Does signing up sign the person in? | **No.** FR-09 doesn't ask for it, and the contract says no | `SCR-03`, line 32, in D1. If D1 is refused, only `user is signed in as Unconfirmed` becomes `the person is not signed in; [Sign in] is offered, and a new link can be asked for after signing in` |

`dev-plan.md` keeps its "if accepted" wording; the condition is now met. **Code and tests:** none.

---

## 7. Scope check and approvals

**The rule** (proposal §7, `stakeholders.md`): every change after M1 goes through a change request that the client accepts; changed specs and designs are then re-approved at A1 and A2. In the pilot you play the client, so your written yes is the acceptance.

| Item | Kind | CR-2 | A1 | A2 | Other |
|---|---|---|---|---|---|
| D1 | Changed behaviour, no new feature | Yes | Yes | Yes | X-db-destructive |
| D2 | Design change; less than the picture showed | Listed | No | Yes | |
| D3 | Changed way of checking | Yes | Yes | Yes | |
| D4 | Changed criterion | Yes | Yes | Yes (plan) | |
| D5 | Site text | Listed | No | No | |
| D6 | Corrections; two pages beyond the screen list | Listed | No | Yes | |

**No item touches the out-of-scope list** of the proposal (§2) or SRS §7. **Legal register:** no new obligation. L-02, L-09 and L-28 name the 18+ confirmation and the privacy link on the password page, L-32 the deletion rule, L-34 the new sign-up. D4 keeps the notice truthful.

**Steps**
1. The edits and `docs/client/changes/CR-2.md` are on the branch `design/change-proposal-2`. The contract lint, the scope check and the critics run on them before the owner is asked.
2. Meanwhile the findings of the 2a review that don't depend on this proposal are fixed on the 2a branch.
3. The owner answers D1 to D6, seeing the finished documents and their differences, and records CR-2, A1, A2 and X-db-destructive. **The new pages have not been seen as pictures yet:** the owner judges them from their descriptions, and the existing pictures of 2a show the old flow. Desktop and phone pictures of every new state are a condition of the design review in step 5, so nothing is merged before they are checked (dev-plan.md §6, 2a-fix, step 4).
4. The document change goes into the 2a branch, the client is regenerated, and 2a-fix is built there.
5. 2a and 2a-fix pass the review loop as a whole and are merged in one pull request. Then 2b starts.

**Can 2a be merged before the answer?** It could, because it does what the approved design in force says. It isn't recommended: the main version would hold the gap for a while, and work would go into a page and a banner that the fix removes. It is the way out only if you refuse D1 or the answer takes long (dev-plan.md §6).

**The approval check has a gap** (as in change proposal 1, §5): A1 doesn't cover `02-requirements.md`, and A2 doesn't cover the ADRs. The difference shown at step 3 must include both.

## 8. Estimate

Factory sessions, same method as the dev-plan (E = (O + 4M + P) / 6). All figures are judgement ⚠️.

| Work | O | M | P | Expected | Carried by |
|---|---|---|---|---|---|
| Document edits (D1 to D6), lint, client, critics | 0.10 | 0.15 | 0.30 | 0.17 | before 2a-fix |
| D1 | 0.25 | 0.45 | 0.85 | 0.48 | 2a-fix (email-change rule in 4b) |
| D2 | 0.05 | 0.10 | 0.25 | 0.12 | 2c |
| D4 (removing the note later) | 0.01 | 0.02 | 0.05 | 0.02 | 4b |
| D5 | 0.01 | 0.03 | 0.05 | 0.03 | 2a-fix |
| One review pass for 2a-fix | 0.05 | 0.10 | 0.20 | 0.11 | 2a-fix |
| Added after the spec critic: staff and first-admin invitations take over an unconfirmed address, with the races; the 18+ line | 0.08 | 0.12 | 0.28 | 0.14 | 2a-fix |
| Added after the spec critic: email change takes over an unconfirmed address | 0.02 | 0.03 | 0.07 | 0.04 | 4b |
| Added after the design critic: two email counts behind a port, the address on the password page, pictures of every new state; the limit for email-change messages | 0.03 | 0.06 | 0.14 | 0.07 | 2a-fix (the last part in 4b) |
| **Total** | **0.60** | **1.06** | **2.19** | **1.17** | |

- **D1 alone,** with its documents and its review: about 1.0.
- **2a-fix** is about 0.7 plus its review. **2c** goes from 0.88 to about 1.0, the limit for one increment. If it runs over, D2 moves to 3c.
- 2b and 3a get slightly smaller (no unconfirmed state). Not counted. The plain IPv6 fix belongs to 2a's review loop.
- No milestone moves. Hosting stays $0.

## 9. Left as it is, and why

**No approved text needs a change before 2c for these:**

| Item | Why |
|---|---|
| OI-G2, OI-D1 (temporary booking texts) | 2b restores the approved texts |
| OI-G4 (the locked-time notice says "cancel the class") | The approved text is right from 3b. 2b words it for the time in between, as a temporary text |
| OI-G3, OI-B2, OI-D3, OI-G5, OI-E1, OI-E2 | Build work; the documents are right. OI-E1 keeps CR-1's rule: accented addresses are refused in every browser |
| OI-D5 ("Good to know" sentences) | Site text for the studio owner, no approved rule |
| OI-D9 (a key against sending a new class twice) | A contract change for a rare case that the page already handles honestly |
| OI-B20 (overlapping classes) | ASSUMPTION-10 already allows them |
| OI-B9 (deleting old emails) | 4b, as planned |
| OI-B15, OI-B17, OI-B18 | For going online (A4) |
| OI-B16, OI-D13 | Known limits (factory ADR-014) |
| A phone number of punctuation only, such as `-------`, is accepted | Harmless, and the field is optional |
| No "Sign up" link in the footer, which `navigation.md` §2 asks for | The document is right; a build point for the 2a review |
| Hiding that an address is registered (ASVS 6.3.8) | You accepted it (ASSUMPTION-19). After D1 it would be a small step: answer 201 and email the account holder. Worth asking again before going online |
| Signing in automatically after choosing a password | OWASP advises against it [S5]; one more way to get a session |

## 10. Corrected and added after the first version
Where this section differs from the "Exact edits" above, it wins.

**After the spec critic** (`.factory/reports/spec-critic-cp2.md`)

| Point | Change |
|---|---|
| An unfinished sign-up still blocked a staff invitation, the first admin and an email change, for good if a stranger kept signing up | It gives way everywhere, by one rule in one place (ADR-004 point 9, races included). FR-24, FR-73, FR-76; new AC-01.5, AC-03.8 (2a-fix) and AC-34.6 (4b); contract text of `inviteStaff`, `requestEmailChange`, `confirmEmail` |
| The person who finishes a sign-up they didn't ask for never confirmed being 18 | SCR-07 says before the button that setting the password confirms it, with the terms and privacy links; that time is stored in `adult_confirmed_at`. FR-12, AC-16.1, NFR-23, L-02, L-09, L-28. The box on the form stays: it turns a minor away before anything is stored |
| The rule that a new password cancels an email change had no criterion | New AC-34.5 (4b) |
| FR-13 contradicted AC-16.4 | A used link says that the account is ready; only expired and replaced links offer a new one |
| The merge order was out of date | One pull request for 2a and 2a-fix (sections 1, 2, 7) |
| Smaller points | FR-09, FR-11, FR-14 and AC-15.6 name the limit of NFR-12; AC-16.5 names the lock of FR-17; FR-17 and US-16 are linked; AC-40.2 counts from the latest sign-up; SCR-07 offers "sign up again" for an unknown link. `traceability.md` is generated: the first gate of 2a-fix renews it |

Criteria: 189 before this proposal, **196** after it (AC-01.5, 03.8, 15.6, 16.5, 16.6, 34.5, 34.6). Must criteria: 167 before, **172** after.

**After the design critic** (`.factory/reports/design-critic-cp2.md`). No criterion was added or removed; AC-15.6 and AC-16.1 were reworded.

| Point | Change |
|---|---|
| One count per mailbox let a stranger lock `ana@` out through `ana+1@` to `ana+5@`, without any working link | Two counts of 5 per hour: the exact address, and all "+" variants together. NFR-12, ASSUMPTION-30, AC-15.6, ADR-007, contract, tests; the remaining risks 3 and 4 say that a block can be repeated every hour |
| The risk about a stranger's details was incomplete | "What remains", CR-2 and architecture §9.3 now also name the person who did sign up, and the mistyped address. The latter is accepted openly |
| Nobody has seen the new pages | Said on page 1, in §7 step 3 and in CR-2; pictures of every new state are a condition in dev-plan.md §6 |
| Locking the holder of an address before knowing its status could deadlock (two admins inviting each other's address) and let anonymous sign-ups lock Active accounts | The status is read without a lock; only an Unconfirmed row is locked, on condition that it still is one. ADR-004 point 9, with the first-admin step as the named exception and a new test |
| The order of the limit and the address check was open | The address is judged first; only a new or unconfirmed one takes a place; a failed sign-up gives it back. `accounts` asks `auth` through the port `ConfirmationEmailLimit` (ADR-007, architecture §3.1) |
| No limit was named for email-change messages | The same two limits, tested in 4b. **Different from the critic's advice in one point:** they have their own counts. In a shared count, five change requests for `ana@` would block Ana's sign-up without a working link, the very fault corrected above |
| The line on the password page left out the agreement to the terms | "By setting a password you confirm that you are 18 or older, agree to the Terms of booking and have read the Privacy notice." FR-12, AC-16.1, SCR-07 |
| "Ask for a new link" led to a page about resetting a password | SCR-06 has a line for people who just signed up, shown to everyone |
| The password page didn't say which address it is for | `LinkCheckResponse.email`, for a valid password link only, shown in a read-only field with `autocomplete="username"`. Checked: every other link state answers without an address (ADR-004 point 3) |
| The hourly limit had no stated boundary | 59:59 nothing is sent, 60:00 it is: NFR-12, AC-15.6, dev-plan.md §6 and §9, with a parallel test at the limit |

**Found while applying the edits** (the lists above missed these)

| File | Change |
|---|---|
| Specification | Stories columns and traces of FR-14, FR-20, FR-22 and FR-30; RULE-17, AC-39.4, ASSUMPTION-19, 20 and 30 and their lines in the SRS follow the new rules; RULE-19 fixes the boundary (at exactly 24 hours the link has expired). The SRS counted 37 permission rows; there were 38 and are now 39 |
| `openapi.yaml` | `login` no longer names Unconfirmed customers. `EmailConfirmationResponse.outcome` loses `ALREADY_CONFIRMED`, which nothing returns any more |
| `architecture.md`, `data-model.md` | FR-22 no longer points to sign-up; "Destructive changes: none planned" names the migration |
| ADR-002, ADR-003, ADR-004, ADR-007 | The 7 days count from `adult_confirmed_at`; the session filter ends every session of an account that isn't Active; a sign-up over the limit for confirmation emails answers 201 |
| Pages | SCR-14 showed unconfirmed customers as disabled results, against FR-71: removed. SCR-09 tells the person that a waiting email change was cancelled. SCR-03 has no filled button after sign-up |

## Sources
All accessed 2026-12-23, read through a fetch tool that returns extracts.
- [S1] OWASP, Email Validation and Verification Cheat Sheet, "Prevent Account Pre-Hijacking": https://cheatsheetseries.owasp.org/cheatsheets/Email_Validation_and_Verification_Cheat_Sheet.html. It says nothing about link scanners; that point is our own reading of the code ⚠️
- [S2] A. Sudhodanan, A. Paverd, "Pre-hijacked accounts: An Empirical Study of Security Failures in User Account Creation on the Web", USENIX Security 2022: https://www.usenix.org/conference/usenixsecurity22/presentation/sudhodanan (listing and figures seen in search results; attacks and mitigations, §4 and §6.2, read in the arXiv version: https://ar5iv.labs.arxiv.org/html/2205.10174)
- [S3] OWASP ASVS 5.0.0, V6 Authentication (6.3.8, 6.4.1): https://raw.githubusercontent.com/OWASP/ASVS/v5.0.0/5.0/en/0x15-V6-Authentication.md. Only chapter V6 was read ⚠️
- [S4] NIST SP 800-63B-4, §3.1.3.1 and §4.2: https://pages.nist.gov/800-63-4/sp800-63b.html
- [S5] OWASP, Forgot Password Cheat Sheet: https://cheatsheetseries.owasp.org/cheatsheets/Forgot_Password_Cheat_Sheet.html
- In the project: `.factory/reports/backend-dev-2a.md`, `frontend-dev-2a.md`, `product-owner-1b.md`; the code of branch `slice-2a/customer-accounts` as read on 2026-12-23. R6 and R7 were passed on by the orchestrator; R7 was checked in the code, and the review report itself was not read. Line numbers refer to the files on that day.
