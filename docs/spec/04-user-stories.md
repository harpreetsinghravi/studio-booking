# User stories: Studio Booking

Format (requirements-method): `US-nn [Must|Should|Could] As a ROLE-x, I want a capability, so that a benefit. Traces: FR-nn, RULE-nn`
Each story: example map (rules → examples → questions), then Gherkin ACs covering happy path, validation, authorisation negative, empty state and rule boundaries. AC ids become `@AC-nn.m` test tags.

All questions Q-01..Q-13 are answered (2026-12-21), so no story has red cards left. `Q-nn` references show which answer a rule comes from.

## Shared examples (test fixtures)
All times are studio time (America/New_York). All people are fictional; emails use `example.com`.
- **Customers:** Ana Ruiz (`ana@example.com`), Ben Okafor, Cara Li, Dan Weiss: Active. Eve Novak: Unconfirmed.
- **Staff:** Olu Adeyemi (ROLE-admin, the studio owner), Mira Chen (ROLE-teacher).
- **"Wheel throwing basics"**: Tue 12 Jan 2027 18:30, 2 h, teacher Mira, capacity 8, price $45. Cancel-by Mon 11 Jan 18:30; promotion cut-off Tue 12 Jan 16:30.
- **"Pinch pots"**: Sat 16 Jan 2027 10:00, 2 h, teacher Mira, capacity 6. Cancel-by Fri 15 Jan 10:00; cut-off Sat 08:00.
- "Full" means Confirmed bookings = capacity.
- Quoted messages are shown with typographic apostrophes (’), however they are typed here.

---

## Slice 0: foundation

## US-01 [Must] As ROLE-admin (the studio owner), I want an admin account to exist as soon as the app is installed, so that I can set up the studio without technical help. Traces: FR-73, FR-75, RULE-20

**Rules → examples**
- RULE-20 there is always at least one Active admin.
  - Fresh installation configured with `owner@example.com` → an Invited admin exists and receives a set-password link.

**Acceptance criteria**
```gherkin
AC-01.1  Given a fresh installation whose configuration names owner@example.com as the first admin
         When the app starts
         Then an admin account for owner@example.com exists with status Invited
         And a set-password email valid for 72 hours is sent to owner@example.com
AC-01.2  Given the first admin has an Active account
         When the app restarts
         Then no further admin account is created and no email is sent
AC-01.3  Given the first admin's set-password link was sent 72 hours and 1 minute ago
         When they open it
         Then they are told the link has expired and to ask the person who runs the system for a new one
AC-01.4  Given the first admin is still Invited and their link has expired
         When the app restarts
         Then a new set-password link is sent to owner@example.com and still only one admin account exists
AC-01.5  Given no Active admin exists, and someone signed up as a customer with owner@example.com and never used the link
         When the app starts
         Then an Invited admin for owner@example.com exists and receives a set-password link valid for 72 hours
         And the customer sign-up is gone and its link no longer works
```

## US-02 [Must] As ROLE-teacher or ROLE-admin, I want to sign in to and out of the back office, so that only studio staff manage classes. Traces: FR-15, FR-16, FR-17, FR-18, FR-81, NFR-12

**Rules → examples**
- Generic failure message; 5 failures in 15 minutes lock the address for 15 minutes. Setting a password through an emailed link ends the lock (AC-06.7).
  - Mira mistypes her password 5 times at 09:00–09:04 → the sixth attempt at 09:05 is refused until 09:19.

**Acceptance criteria**
```gherkin
AC-02.1  Given Mira has an Active teacher account
         When she signs in with her email and password
         Then she sees the back-office class list
AC-02.2  Given Mira has an Active teacher account
         When she signs in with a wrong password
         Then she sees "Email or password is incorrect" and stays signed out
AC-02.3  Given 5 sign-in attempts for Mira's email failed within the last 15 minutes
         And no password has been set through an emailed link since
         When anyone tries to sign in as Mira with the correct password
         Then sign-in is refused with the time when it can be tried again
AC-02.4  Given Mira is signed in
         When she signs out
         Then her session ends and opening a back-office page asks her to sign in
AC-02.5  Given Ana is signed in as a customer
         When she requests the back-office class list
         Then access is refused and no class roster data is returned
AC-02.6  Given nobody is signed in
         When a visitor requests a back-office page
         Then they are asked to sign in
```

## US-03 [Must] As ROLE-admin, I want to invite staff members, so that teachers can run their classes in the app. Traces: FR-74, FR-75, FR-76, FR-22, FR-81, RULE-20

**Rules → examples**
- One email = one account; set-password link valid 72 hours; passwords 15–64 characters.
  - Olu invites Mira as Teacher → Mira gets a link, sets "terracotta glaze kiln 22" → Active.
  - Olu invites `ana@example.com` (a customer) → refused.

**Acceptance criteria**
```gherkin
AC-03.1  Given Olu is signed in as admin
         When he creates a staff account for "Mira Chen", mira@example.com, role Teacher
         Then the account appears in the staff list with status Invited
         And Mira receives a set-password email valid for 72 hours
AC-03.2  Given Mira has an unexpired set-password link
         When she sets a 15-character password that is not on the blocklist
         Then her account becomes Active and she can sign in
AC-03.3  Given Mira has an unexpired set-password link
         When she sets the password "password1234567"
         Then it is refused because it is a common password
AC-03.4  Given Ana has an Active customer account with ana@example.com
         When Olu creates a staff account for ANA@example.com
         Then it is refused with "This email address is already in use"
AC-03.5  Given Olu is creating a staff account
         When he leaves the name empty and enters "mira@" as email
         Then nothing is saved and each field shows its error
AC-03.6  Given Mira is signed in as teacher
         When she requests the staff-account list or tries to create a staff account
         Then access is refused
AC-03.7  Given Olu is the only staff member
         When he opens the staff list
         Then it lists only Olu and offers "Invite a staff member"
AC-03.8  Given someone signed up as a customer with mira@example.com and has not used the link
         When Olu creates a staff account for mira@example.com
         Then the account appears in the staff list with status Invited and Mira receives a set-password email valid for 72 hours
         And the customer sign-up is gone and its link no longer works
         But if a password was set through that link before the invitation is stored, the invitation is refused as in AC-03.4
```

## US-04 [Must] As ROLE-admin, I want to deactivate a staff account, so that people who leave lose access. Traces: FR-77, FR-78, RULE-20, Q-08, Q-09

**Rules → examples**
- Not self, not the last admin, not someone teaching an upcoming Scheduled class; deactivation erases email and password, keeps the name.
  - Mira teaches no upcoming class → deactivated; past classes still show "Mira Chen".

**Acceptance criteria**
```gherkin
AC-04.1  Given Mira teaches no Scheduled class that has not started and is signed in elsewhere
         When Olu deactivates Mira
         Then Mira's session ends, she can no longer sign in
         And her past classes still show "Mira Chen" as teacher
AC-04.2  Given Mira's account was deactivated
         When anyone views the stored staff account
         Then it holds no email address or password
AC-04.3  Given Mira teaches "Pinch pots" on Sat 16 Jan 2027, which has not started
         When Olu tries to deactivate Mira
         Then it is refused with "Mira Chen teaches 1 upcoming class. Reassign or cancel it first."
AC-04.4  Given Olu is the only Active admin
         When Olu tries to deactivate his own account
         Then it is refused with the reason
AC-04.5  Given Mira is signed in as teacher
         When she tries to deactivate Olu
         Then access is refused
```

## US-05 [Should] As ROLE-admin, I want to change a staff member's role, so that the owner can share or withdraw admin rights. Traces: FR-79, FR-80, RULE-20

**Acceptance criteria**
```gherkin
AC-05.1  Given Mira is an Active teacher
         When Olu changes her role to Admin
         Then on her next request Mira can open the staff-account list
AC-05.2  Given Olu is the only Active admin
         When Olu changes his own role to Teacher
         Then it is refused because the studio would have no admin
AC-05.3  Given Mira is signed in as teacher
         When she tries to change her own role
         Then access is refused
```

## US-06 [Must] As a customer or staff member (ROLE-customer, ROLE-teacher, ROLE-admin), I want to reset a forgotten password by email, so that I can get back in without calling anyone. Traces: FR-17, FR-20, FR-21, FR-22, NFR-12

**Rules → examples**
- Same message whether or not the address exists; link single-use, valid 60 minutes; resetting ends all sessions.
  - Ana requests a reset at 09:00 → link works until 10:00; a second use fails.

**Acceptance criteria**
```gherkin
AC-06.1  Given Ana has an Active account
         When she requests a password reset for ana@example.com
         Then she sees "If an account exists for this address, we've sent a link"
         And she receives a reset link valid for 60 minutes
AC-06.2  Given no account exists for zed@example.com
         When a visitor requests a password reset for zed@example.com
         Then they see the same message as in AC-06.1 and no email is sent
AC-06.3  Given Ana received a reset link 59 minutes ago and is signed in on another device
         When she sets a new valid password through the link
         Then she can sign in with the new password and her other session has ended
AC-06.4  Given Ana received a reset link 61 minutes ago
         When she opens it
         Then she is told it has expired and can request a new one
AC-06.5  Given Ana has already used her reset link
         When she opens it again
         Then she is told it no longer works
AC-06.6  Given Ana has a valid reset link
         When she enters a 14-character password
         Then it is refused with "Use at least 15 characters"
AC-06.7  Given sign-in for Ana's email is refused after 5 failed attempts and she has asked for a reset link
         When she tries to sign in before using the link
         Then sign-in is still refused
         When she then sets a new valid password through the link
         Then she can sign in with the new password at once
```

---

## Slice 1: walking skeleton (classes and schedule)

## US-07 [Must] As ROLE-visitor, I want to read the studio's privacy notice, terms of booking and accessibility statement, so that I know how my data and bookings are handled before signing up. Traces: FR-08, NFR-23

**Acceptance criteria**
```gherkin
AC-07.1  Given a visitor is on any page
         When they follow the footer links
         Then they can open the privacy notice, the terms of booking and the accessibility statement
AC-07.2  Given the legal texts are drafts
         When a visitor opens any of the three pages
         Then the page shows a note that the text is a draft awaiting legal review
```

## US-08 [Must] As ROLE-teacher or ROLE-admin, I want to create a class, so that customers can see and book it. Traces: FR-54, FR-55, FR-56, FR-95, RULE-13, Q-12

**Rules → examples**
- RULE-13 single session, future start, field rules; teacher from Active staff.
  - Mira creates "Wheel throwing basics", Tue 12 Jan 2027 18:30, 2 h, Mira, 8, $45 → on the schedule with "8 seats left".
  - Start yesterday → refused. Capacity 31 → refused.

**Acceptance criteria**
```gherkin
AC-08.1  Given Mira is signed in as teacher and it is Mon 4 Jan 2027
         When she creates "Wheel throwing basics" on Tue 12 Jan 2027 at 18:30 for 2 hours, taught by Mira, capacity 8, price $45
         Then the class is Scheduled
         And the public schedule shows it with "8 seats left"
AC-08.2  Given it is Mon 4 Jan 2027 10:00
         When Mira creates a class starting Mon 4 Jan 2027 at 10:00
         Then nothing is saved and the start shows "Choose a start time in the future"
AC-08.3  Given Mira is creating a class
         When she enters capacity 31, duration 20 minutes and a 2-character title
         Then nothing is saved and each of the three fields shows its allowed range
AC-08.4  Given capacity 1 and capacity 30 are the limits
         When Mira saves one class with capacity 1 and another with capacity 30
         Then both classes are saved
AC-08.5  Given Mira is creating a class and a deactivated staff member exists
         When she chooses the teacher
         Then only Active staff members are offered
AC-08.6  Given Ana is signed in as a customer
         When she submits a new class to the system
         Then it is refused and no class is created
AC-08.7  Given Mira is creating a class
         When she enters the start Sun 14 Mar 2027 at 2:30 AM, a time skipped when clocks go forward
         Then nothing is saved and the start shows "This time doesn’t exist on Sun 14 Mar 2027 because clocks go forward at 2:00 AM. Choose another time."
AC-08.8  Given Mira is creating a class
         When she enters the start Sun 7 Nov 2027 at 1:30 AM, a time that happens twice when clocks go back
         Then nothing is saved and the start shows "This time happens twice on Sun 7 Nov 2027 because clocks go back at 2:00 AM. Choose another time."
```

## US-09 [Must] As ROLE-visitor, I want to see the upcoming class schedule with seats left, so that I can decide what to book without contacting the studio. Traces: FR-01, FR-02, FR-03, FR-06, FR-07, NFR-29, RULE-01, RULE-15, Q-10

**Rules → examples**
- RULE-15 classes from now on, start order; leave at start. RULE-01 seats left.
  - Tue 12 Jan 18:29 → "Wheel throwing basics" listed; 18:30 → not listed.

**Acceptance criteria**
```gherkin
AC-09.1  Given "Wheel throwing basics" has 5 Confirmed bookings and "Pinch pots" has none
         When a visitor opens the schedule
         Then "Wheel throwing basics" is listed before "Pinch pots"
         And it shows "Tue 12 Jan, 6:30 PM EST", "2 h", "Mira Chen" and "3 seats left"
         And the date a screen reader announces for that row includes the year 2027
         And "Pinch pots" shows "6 seats left"
AC-09.2  Given "Pinch pots" has 6 Confirmed bookings out of 6
         When a visitor opens the schedule
         Then "Pinch pots" shows "Full" and an option to join the waitlist
AC-09.3  Given it is Tue 12 Jan 2027 18:29:59
         When a visitor opens the schedule
         Then "Wheel throwing basics" is listed
AC-09.4  Given it is Tue 12 Jan 2027 18:30:00
         When a visitor opens the schedule
         Then "Wheel throwing basics" is not listed
AC-09.5  Given no class starts later than now
         When a visitor opens the schedule
         Then they see "No classes scheduled yet. Check back soon." and the studio's contact details
AC-09.6  Given any public page is shown
         When a visitor looks at it
         Then a notice says the studio, classes and people are sample data
AC-09.7  Given go-live has not been approved (A4) and the indexing setting is at its default
         When the schedule, a class details page, a legal page, an API endpoint, a static file and a page that does not exist are requested
         Then every response carries the header "X-Robots-Tag: noindex"
         And robots.txt, if present, does not disallow any of those addresses
```

## US-10 [Must] As ROLE-visitor, I want to see a class's details, so that I know what it is, when it ends, what it costs at the studio and until when I could cancel. Traces: FR-05, FR-06, ASSUMPTION-05

**Acceptance criteria**
```gherkin
AC-10.1  Given it is Mon 4 Jan 2027 and "Wheel throwing basics" has 3 seats left
         When a visitor opens its details
         Then they see the title, description, "Tue 12 Jan 2027, 6:30 PM – 8:30 PM EST", teacher Mira Chen, "3 seats left" and "$45, paid at the studio"
         And they see "If you book now, you can cancel online until Mon 11 Jan 2027, 6:30 PM EST"
AC-10.2  Given "Pinch pots" has no price set
         When a visitor opens its details
         Then no price is shown
AC-10.3  Given a class address that does not exist
         When a visitor opens it
         Then they see a "Class not found" page with a link to the schedule
```

## US-11 [Must] As ROLE-teacher or ROLE-admin, I want a back-office list of upcoming and recent classes with their bookings, so that I can see at a glance how full each class is. Traces: FR-57

**Acceptance criteria**
```gherkin
AC-11.1  Given "Wheel throwing basics" has 8 of 8 booked and 2 waiting, and a class on Tue 5 Jan 2027 has ended
         When Mira opens the class list on Thu 7 Jan 2027
         Then upcoming classes are listed in start order with "8 / 8 booked" and "2 waiting" for "Wheel throwing basics"
         And the Tue 5 Jan class appears under recent classes
AC-11.2  Given a class started 31 days ago
         When Mira opens the class list
         Then that class is not shown
AC-11.3  Given no classes exist
         When Mira opens the class list
         Then she sees "No classes yet" and a "Create a class" action
AC-11.4  Given Ana is signed in as a customer
         When she requests the back-office class list
         Then access is refused
```

## US-12 [Must] As ROLE-teacher or ROLE-admin, I want to edit a class, so that I can fix details or reschedule it before anyone books. Traces: FR-58, FR-59, FR-60, FR-95, RULE-10, Q-07

**Rules → examples**
- Title, description, teacher, price any time before start, no emails. Start and duration only with no Confirmed booking and no Waiting entry.
  - No bookings: move "Pinch pots" to 11:00 → saved. 1 booking: move → refused.

**Acceptance criteria**
```gherkin
AC-12.1  Given "Wheel throwing basics" has 5 Confirmed bookings
         When Mira changes its description and its teacher to Olu
         Then the class details show the new description and teacher
         And no email is sent to the 5 customers
AC-12.2  Given "Pinch pots" has no bookings and no Waiting entries
         When Mira changes its start to Sat 16 Jan 2027 11:00 and duration to 3 hours
         Then the schedule shows "Pinch pots" at 11:00 AM for 3 h
AC-12.3  Given "Pinch pots" has 1 Confirmed booking
         When Mira changes its start or its duration
         Then the change is refused with "People are booked on this class. Cancel it and create a new one to change the time."
AC-12.4  Given "Wheel throwing basics" started 10 minutes ago
         When Mira tries to edit it
         Then the change is refused because the class has started
AC-12.5  Given Ana is signed in as a customer
         When she submits a change to "Pinch pots"
         Then it is refused and the class is unchanged
```

## US-13 [Should] As ROLE-teacher or ROLE-admin, I want to copy a class, so that I can schedule a repeat session without retyping it. Traces: FR-64, ASSUMPTION-05

**Acceptance criteria**
```gherkin
AC-13.1  Given "Wheel throwing basics" exists
         When Mira copies it
         Then a new-class form opens with its title, description, duration, teacher, capacity and price, and an empty start
AC-13.2  Given Mira copied a class
         When she saves without a start
         Then nothing is saved and the start shows it is required
AC-13.3  Given Ana is signed in as a customer
         When she requests the copy of "Wheel throwing basics" (the prefilled new-class data)
         Then access is refused and no class data is returned
```

## US-14 [Should] As ROLE-teacher or ROLE-admin, I want to delete a class nobody has ever booked, so that mistakes don't clutter the schedule. Traces: FR-65, FR-66, Q-07

**Acceptance criteria**
```gherkin
AC-14.1  Given "Pinch pots" has never had a booking or waitlist entry
         When Mira deletes it after confirming "Delete Pinch pots?"
         Then it no longer appears on the schedule or the class list
AC-14.2  Given "Pinch pots" had one booking that was later cancelled
         When Mira tries to delete it
         Then it is refused and she is offered to cancel the class instead
AC-14.3  Given "Pinch pots" has never had a booking or waitlist entry and Ana is signed in as a customer
         When she submits a deletion of "Pinch pots"
         Then it is refused and "Pinch pots" is still on the schedule
```

---

## Slice 2: booking and cancellation

## US-15 [Must] As ROLE-visitor, I want to sign up for a customer account, so that I can book classes. Traces: FR-09, FR-10, FR-11, FR-14, RULE-19, NFR-12, NFR-23, ASSUMPTION-01, ASSUMPTION-03

**Rules → examples**
- Name, email, optional phone, 18+ confirmation; account starts Unconfirmed, without a password; the address of a confirmed account is refused; signing up again with an unconfirmed address replaces the first sign-up.
  - Eve signs up → Unconfirmed, email with a link to choose a password.

**Acceptance criteria**
```gherkin
AC-15.1  Given no account exists for eve@example.com
         When Eve signs up with name "Eve Novak", eve@example.com, no phone, and confirms she is 18 or older
         Then her account exists with status Unconfirmed and has no password
         And she receives a link, valid for 24 hours, to choose one
AC-15.2  Given a visitor is signing up
         When they submit without the 18+ confirmation
         Then no account is created and the confirmation shows "You must be 18 or older to book classes"
AC-15.3  Given a visitor is signing up
         When they enter no name, "eve@example" as email and phone "abc"
         Then no account is created and each of the three fields shows its error
AC-15.4  Given Ana has an Active account with ana@example.com
         When a visitor signs up with Ana@Example.com
         Then no account is created and they see "An account with this email already exists. Sign in or reset your password."
AC-15.5  Given a visitor opens sign-up
         When they read the form
         Then a link to the privacy notice and the terms of booking is shown before the submit button
AC-15.6  Given someone signed up with eve@example.com at 10:00:00 and never used the link
         When Eve signs up with the same address
         Then she sees the same result as for a new sign-up and one account exists, with the details she entered
         And she receives a new link and the earlier link no longer works
         When 5 confirmation emails have gone to eve@example.com since 10:00:00 and someone signs up with it at 10:59:59
         Then they see the same result, but nothing is stored or sent and the last link still works
         But the same sign-up at 11:00:00 is stored and a new link is sent
         And sign-ups with eve+1@example.com to eve+5@example.com never stop a sign-up with eve@example.com
```

## US-16 [Must] As ROLE-customer, I want to confirm my email address, so that I can book and receive messages about my bookings. Traces: FR-12, FR-13, FR-14, FR-16, FR-17, FR-20, FR-22, RULE-19, NFR-23

**Acceptance criteria**
```gherkin
AC-16.1  Given Eve's confirmation link was sent 23 hours and 59 minutes ago
         When she opens it
         Then the page says before the button "By setting a password you confirm that you are 18 or older, agree to the Terms of booking and have read the Privacy notice.", with links to both
         When she chooses a valid password
         Then her account is Active, that moment is stored as her 18+ confirmation, and she is told that her account is ready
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
         And every sign-in for ana@example.com is refused, with "Email or password is incorrect" until FR-17 locks the address
         When Ana then chooses a password through the link
         Then only that password signs in
AC-16.6  Given Eve signed up and has not used her link
         When she asks for a password reset for eve@example.com
         Then she sees the same message as in AC-06.1
         And she receives a new link, valid for 24 hours, to choose her password
```

## US-17 [Must] As ROLE-customer, I want to sign in and out and come back to the class I was looking at, so that booking takes as few steps as possible. Traces: FR-15, FR-16, FR-18, FR-19

**Acceptance criteria**
```gherkin
AC-17.1  Given a visitor is on the details of "Pinch pots" and has an Active account
         When they choose to book and sign in as Ana
         Then they are back on the details of "Pinch pots", signed in
AC-17.2  Given Ana has an Active account
         When she signs in with a wrong password
         Then she sees "Email or password is incorrect"
AC-17.3  Given Ana is signed in
         When she signs out
         Then My bookings asks her to sign in
```

## US-18 [Must] As ROLE-customer, I want to book a seat in a class, so that my place is secured without phoning the studio. Traces: FR-26, FR-29, FR-30, FR-31, FR-32, FR-47, FR-94, RULE-02, RULE-03, RULE-04, RULE-19, NFR-12, Q-11

**Rules → examples**
- RULE-02 one seat per customer per class; RULE-03 open until start; RULE-19 confirmed email; FR-32 warning after cancel-by.
  - Ana books "Pinch pots" Mon 4 Jan → Confirmed, 5 seats left, email with cancel-by Fri 15 Jan 10:00 AM.
  - Ana books "Pinch pots" Fri 15 Jan 11:00 (after cancel-by) → warned first.

**Acceptance criteria**
```gherkin
AC-18.1  Given it is Mon 4 Jan 2027, Ana is signed in and "Pinch pots" has 6 seats left
         When Ana books "Pinch pots"
         Then her booking is Confirmed and the class shows "5 seats left"
         And Ana receives a "Booking confirmed" email with the class, teacher and "Cancel online until Fri 15 Jan 2027, 10:00 AM EST"
AC-18.2  Given Ana holds a Confirmed booking for "Pinch pots"
         When she books "Pinch pots" again
         Then it is refused with "You're already booked for this class" and seats left is unchanged
AC-18.3  Given Eve signed up and has not used her link
         When she chooses to book "Pinch pots"
         Then she is asked to sign in, and the page says "Just signed up? Use the link in our email to choose a password."
         And she can ask for a new link there, and holds no booking for "Pinch pots"
AC-18.4  Given it is Fri 15 Jan 2027 11:00 and "Pinch pots" has a free seat
         When Ana starts booking "Pinch pots"
         Then before confirming she is told "This class starts in less than 24 hours, so this booking can't be cancelled online"
AC-18.5  Given it is Sat 16 Jan 2027 10:00:00
         When Ana books "Pinch pots"
         Then it is refused with "This class has already started"
AC-18.6  Given "Pinch pots" is Cancelled
         When Ana books it
         Then it is refused with "This class has been cancelled"
AC-18.7  Given Ana presses Book twice within 2 seconds
         When both requests reach the system
         Then exactly one booking exists and Ana sees no error page
AC-18.8  Given Ana is signed in as a customer
         When she submits a booking for "Pinch pots" naming Ben as the customer
         Then it is refused and Ben holds no booking for "Pinch pots"
AC-18.9  Given Ana has booked "Pinch pots"
         When her "Booking confirmed" email arrives
         Then its sender name is the studio's name and its subject contains "Booking confirmed" and "Pinch pots"
         And its body holds only the booking details, the cancel-by time and the studio's contact details
         And its footer shows the studio's name and postal address
AC-18.10 Given Ana made 20 bookings of her own within the last 60 minutes, or 5 for "Pinch pots" within the last 24 hours, cancelled ones included
         And she holds no booking for "Pinch pots", which has seats left
         When she books "Pinch pots"
         Then it is refused, nothing is stored and no email is sent
         And she is told when she can try again and shown the studio's phone number
         And the same request is accepted exactly 60 minutes after the first of the 20, or exactly 24 hours after the first of the 5; when both apply, the later
```

## US-19 [Must] As ROLE-customer, I want the last seat to go to exactly one person, so that nobody is turned away at the studio door. Traces: FR-27, FR-28, RULE-01, NFR-03

**Rules → examples**
- RULE-01 confirmed only if a seat is free when stored.
  - 1 seat left; Ana and Ben book in the same second → one Confirmed, one refused.

**Acceptance criteria**
```gherkin
AC-19.1  Given "Pinch pots" has 1 seat left and 20 customers request it at the same moment
         When all requests are processed
         Then exactly 1 booking is Confirmed and "Pinch pots" holds 6 Confirmed bookings
         And the other 19 customers see "This class has just filled up"
AC-19.2  Given Ben opened "Pinch pots" when it showed "1 seat left" and Ana has since taken that seat
         When Ben books it at Mon 4 Jan 2027 12:00
         Then it is refused with "This class has just filled up" and he is offered the waitlist
AC-19.3  Given "Pinch pots" is full and it is Sat 16 Jan 2027 08:30, after the promotion cut-off
         When Ben books it
         Then it is refused with "This class has just filled up" and no waitlist is offered
```

## US-20 [Must] As ROLE-customer, I want to see my bookings and waitlist places, so that I know what I've booked and until when I can cancel. Traces: FR-33, FR-34, FR-35, FR-36, FR-06, RULE-04, RULE-14, ASSUMPTION-18

**Acceptance criteria**
```gherkin
AC-20.1  Given Ana has Confirmed bookings for "Wheel throwing basics" and "Pinch pots" and is #2 on another class's waitlist
         When she opens My bookings on Mon 4 Jan 2027
         Then upcoming items are listed in start order
         And "Wheel throwing basics" shows "Cancel online until Mon 11 Jan 2027, 6:30 PM EST"
         And the waitlist item shows "Waitlist position 2"
AC-20.2  Given Ana attended a class on Tue 5 Jan 2027 and cancelled another
         When she opens My bookings
         Then both appear under past and cancelled, newest first, with their status
AC-20.3  Given Ana has no bookings or waitlist places
         When she opens My bookings
         Then she sees "You have no bookings yet" and a link to the schedule
AC-20.4  Given Ben holds a Confirmed booking
         When Ana requests Ben's booking by its address
         Then she gets "Not found" and no detail of Ben's booking
AC-20.5  Given a class on Sun 14 Mar 2027 at 10:00 AM EDT
         When Ana books it on Mon 1 Mar 2027
         Then My bookings shows "Cancel online until Sat 13 Mar 2027, 9:00 AM EST"
```

## US-21 [Must] As ROLE-customer, I want to cancel my booking up to 24 hours before the class, so that someone else can have my seat. Traces: FR-36, FR-37, FR-38, FR-49, RULE-04, RULE-05, Q-04

**Rules → examples**
- RULE-04 cancel-by = start − 24 elapsed hours; exactly at the line is allowed.
  - "Pinch pots" Sat 10:00: Fri 10:00:00 → allowed; Fri 10:00:01 → refused.

**Acceptance criteria**
```gherkin
AC-21.1  Given Ana holds a Confirmed booking for "Pinch pots" and it is Fri 15 Jan 2027 09:59
         When she cancels it
         Then the booking is Cancelled by customer, the class shows one more seat left
         And Ana receives a cancellation email
AC-21.2  Given it is Fri 15 Jan 2027 10:00:00
         When Ana cancels her "Pinch pots" booking
         Then the booking is Cancelled by customer
AC-21.3  Given it is Fri 15 Jan 2027 10:00:01
         When Ana tries to cancel her "Pinch pots" booking
         Then it is refused with "Too late to cancel online. Please contact the studio." and the studio's phone number
         And the booking stays Confirmed
AC-21.4  Given Ben holds a Confirmed booking for "Pinch pots"
         When Ana sends a cancellation for Ben's booking
         Then she gets "Not found" and Ben's booking stays Confirmed
AC-21.5  Given Ana cancelled her "Pinch pots" booking and a seat is free
         When she books "Pinch pots" again
         Then she holds a new Confirmed booking
```

## US-22 [Must] As ROLE-teacher, I want to see who is booked on a class, so that I can prepare materials and greet people. Traces: FR-67, FR-90, RULE-11, Q-08

**Acceptance criteria**
```gherkin
AC-22.1  Given "Pinch pots" has Confirmed bookings for Ana (phone 555-0142) and Ben (no phone)
         When Mira opens the "Pinch pots" roster
         Then she sees Ana and Ben with email, phone where given, and booking time, and "2 / 6 booked"
AC-22.2  Given "Pinch pots" has no bookings
         When Mira opens its roster
         Then she sees "No one has booked yet"
AC-22.3  Given Ana is signed in as a customer
         When she requests the "Pinch pots" roster
         Then access is refused and no names are returned
AC-22.4  Given Mira is signed in as teacher
         When she looks for a list or export of all customers
         Then none exists in the back office
```

## US-23 [Must] As ROLE-teacher, I want to cancel a customer's booking when they phone in late, so that the seat can go to someone else. Traces: FR-39, FR-49, FR-52, RULE-05, Q-04, Q-06

**Rules → examples**
- RULE-05 staff may cancel any Confirmed booking until the class starts.
  - Ana phones Fri 18:00 about Sat 10:00 → Mira cancels → Cancelled by staff, Ana emailed.

**Acceptance criteria**
```gherkin
AC-23.1  Given Ana holds a Confirmed booking for "Pinch pots" and it is Fri 15 Jan 2027 18:00
         When Mira cancels Ana's booking after confirming "Cancel Ana Ruiz's booking for Pinch pots?"
         Then the booking is Cancelled by staff and the class shows one more seat left
         And Ana receives a cancellation email
         And no email is sent to any staff member
AC-23.2  Given it is Sat 16 Jan 2027 10:00:00
         When Mira tries to cancel Ana's "Pinch pots" booking
         Then it is refused because the class has started
AC-23.3  Given Ana is signed in as a customer
         When she sends a staff cancellation for Ben's booking
         Then access is refused and Ben's booking stays Confirmed
```

## US-40 [Must] As ROLE-visitor, I want the privacy notice, terms of booking and accessibility statement to say exactly how my data, my bookings and accessibility problems are handled, so that I can decide whether to sign up and book. Traces: FR-91, FR-92, FR-93, NFR-23, RULE-04, RULE-08, RULE-10, ASSUMPTION-31, ASSUMPTION-32 (added at P3 from `docs/legal/obligations.md`)

**Rules → examples**
- The texts restate the approved rules and data map; they never promise more than the app does.
  - Terms: "Pinch pots", Sat 16 Jan 2027 10:00 AM EST → "you can cancel online until Fri 15 Jan 2027, 10:00 AM EST; after that, call the studio".
  - Privacy notice: the retention row for bookings says "24 months after the class, then anonymised" (RULE-17).
- Must pass before sign-up goes live (slice 2), because the privacy notice is linked at sign-up (NFR-23).

**Acceptance criteria**
```gherkin
AC-40.1  Given a visitor opens the privacy notice
         When they read it
         Then it has a section for each of: who we are and how to contact us; what we collect, why, on what basis and for how long; who receives it; no selling, sharing or tracking; cookies; your rights and how to use them; Do Not Track; changes; adults only
         And it shows its effective date
AC-40.2  Given a visitor opens the privacy notice
         When they read the retention section
         Then it gives 24 months for booking, waitlist and attendance records, 7 days after the latest sign-up for unconfirmed accounts, deletion after 24 months without sign-in or booking following a 30-day warning, 30 days for logs, email records and backups
         And while automatic deletion is not switched on, it says so and that it starts before the site opens to real customers
AC-40.3  Given a visitor opens the terms of booking
         When they read them
         Then they state that booking online costs nothing and the price is paid at the studio, one seat per customer per class, cancel online until 24 hours before the start with a worked example, later cancellations by phoning the studio, no fee for late cancellation or no-show, the waitlist closing 2 hours before the start, what happens when the studio cancels a class, and that no separate cooling-off period applies
         And they contain no "void where prohibited" wording
AC-40.4  Given a visitor opens the accessibility statement
         When they read it
         Then it names WCAG 2.2 AA, the date of the last accessibility test, known limitations, and the studio's email address and phone number for reporting a barrier with "We reply within 5 business days"
```

---

## Slice 3: waitlist, class changes and attendance

## US-24 [Should] As ROLE-teacher, I want to book a seat or a waitlist place for a customer who phones or walks in, so that they get the same place as if they had booked online. Traces: FR-71, FR-72, FR-47, RULE-16, Q-13

**Rules → examples**
- RULE-16 existing Active customers only, found by ≥ 3 characters of name or email, max 10 results; same rules and email.
  - Mira searches "ruiz" → Ana Ruiz; books her into "Pinch pots" → Ana gets "Booking confirmed".

**Acceptance criteria**
```gherkin
AC-24.1  Given "Pinch pots" has 2 seats left
         When Mira searches "ruiz", picks Ana Ruiz and books her into "Pinch pots"
         Then Ana holds a Confirmed booking and receives a "Booking confirmed" email
AC-24.2  Given "Pinch pots" is full and before its cut-off
         When Mira adds Ana to its waitlist
         Then Ana holds a Waiting entry at the last position and sees it in My bookings
AC-24.3  Given Mira types "ru"
         When the search runs
         Then no results are listed and she is asked for at least 3 characters
AC-24.4  Given Ana already holds a Confirmed booking for "Pinch pots"
         When Mira books Ana into "Pinch pots"
         Then it is refused with "Ana Ruiz is already booked for this class"
AC-24.5  Given no customer matches "zed"
         When Mira searches "zed"
         Then she sees "No customer found" and no option to create a customer account
AC-24.6  Given Ana is signed in as a customer
         When she uses the staff customer search
         Then access is refused
```

## US-26 [Must] As ROLE-customer, I want to join the waitlist of a full class, so that I can get a seat if one frees up. Traces: FR-03, FR-30, FR-40, FR-41, FR-42, RULE-06, RULE-08, NFR-12, Q-05

**Rules → examples**
- RULE-06 only when full and before the cut-off; order by join time.
  - "Pinch pots" full: Ana joins 09:00 → #1; Ben 09:05 → #2. Sat 08:00 → closed.

**Acceptance criteria**
```gherkin
AC-26.1  Given "Pinch pots" is full and nobody is waiting
         When Ana joins its waitlist on Mon 4 Jan 2027 09:00
         Then she holds a Waiting entry and sees "You're number 1 on the waitlist"
AC-26.2  Given Ana is #1 on the "Pinch pots" waitlist
         When Ben joins at 09:05
         Then Ben sees "You're number 2 on the waitlist"
AC-26.3  Given "Pinch pots" has 1 seat left
         When Ana asks to join its waitlist
         Then it is refused and she is offered to book the free seat
AC-26.4  Given "Pinch pots" is full and it is Sat 16 Jan 2027 07:59:59
         When Ben joins its waitlist
         Then he holds a Waiting entry
AC-26.5  Given "Pinch pots" is full and it is Sat 16 Jan 2027 08:00:00
         When Ben asks to join its waitlist
         Then it is refused with "The waitlist for this class has closed."
AC-26.6  Given Ana holds a Waiting entry for "Pinch pots"
         When she asks to join again
         Then it is refused with "You're already on the waitlist for this class"
AC-26.7  Given Eve signed up and has not used her link, and "Pinch pots" is full
         When she asks to join its waitlist
         Then she is asked to sign in, as in AC-18.3, and holds no Waiting entry for "Pinch pots"
AC-26.8  Given Ana is signed in as a customer and "Pinch pots" is full
         When she submits a waitlist join naming Ben as the customer
         Then it is refused and Ben holds no Waiting entry for "Pinch pots"
AC-26.9  Given a full class starts Sun 14 Mar 2027 at 4:00 AM EDT, so its promotion cut-off is 1:00 AM EST (2 elapsed hours before)
         When Ben asks to join its waitlist at Sun 14 Mar 2027 1:00:00 AM EST
         Then it is refused with "The waitlist for this class has closed."
AC-26.10 Given Ana joined 20 waitlists herself within the last 60 minutes, or the "Pinch pots" waitlist 5 times within the last 24 hours, left and ended places included
         And "Pinch pots" is full, its waitlist is open, and she holds no booking or Waiting entry for it
         When she asks to join its waitlist
         Then it is refused, nothing is stored and no email is sent
         And she is told when she can try again and shown the studio's phone number
         And the same request is accepted exactly 60 minutes after the first of the 20, or exactly 24 hours after the first of the 5; when both apply, the later
```

## US-27 [Must] As ROLE-customer, I want to leave a waitlist, so that I'm not given a seat I no longer want. Traces: FR-43, RULE-06

**Acceptance criteria**
```gherkin
AC-27.1  Given Ana is #1 and Ben #2 on the "Pinch pots" waitlist
         When Ana leaves the waitlist
         Then Ana's entry is Left and Ben sees "You're number 1 on the waitlist"
AC-27.2  Given Ana left the waitlist of the full "Pinch pots" while Ben is waiting
         When she joins again
         Then she is placed after Ben
AC-27.3  Given Ben holds a Waiting entry
         When Ana sends a request to remove Ben's entry
         Then she gets "Not found" and Ben's entry stays Waiting
```

## US-28 [Must] As ROLE-customer on a waitlist, I want to get a freed seat automatically, so that I don't have to watch the schedule. Traces: FR-36, FR-44, FR-48, FR-53, RULE-07, RULE-08, RULE-09, NFR-04, Q-05, Q-06

**Rules → examples**
- RULE-07 freed seat → earliest Waiting entry in the same operation; RULE-09 promoted after the 24-hour mark → cancel by the cut-off.
  - Cara cancels Mon 11 Jan; Ana #1 → Confirmed, emailed.
  - Promoted Mon 11 Jan 20:00 for Tue 18:30 → cancel by Tue 16:30.

**Acceptance criteria**
```gherkin
AC-28.1  Given "Wheel throwing basics" is full, Ana is #1 and Ben #2, and it is Sun 10 Jan 2027 12:00
         When Cara cancels her booking
         Then Ana holds a Confirmed booking and her entry is Promoted
         And Ben is #1 and the class still shows "Full"
         And Ana receives a "You have a seat" email with "Cancel online until Mon 11 Jan 2027, 6:30 PM EST"
AC-28.2  Given "Wheel throwing basics" is full, Ana is #1, and Cara cancels at the same moment Dan books
         When both requests are processed
         Then Ana holds the freed seat and Dan is told the class is full
AC-28.3  Given "Wheel throwing basics" is full and Ana is #1, and it is Mon 11 Jan 2027 20:00
         When Mira cancels Cara's booking
         Then Ana's new booking shows "Cancel online until Tue 12 Jan 2027, 4:30 PM EST"
AC-28.4  Given Ana was promoted on Mon 11 Jan 2027 at 20:00 and it is Tue 12 Jan 2027 16:30:00
         When she cancels the booking
         Then it is Cancelled by customer
AC-28.5  Given Ana was promoted on Mon 11 Jan 2027 at 20:00 and it is Tue 12 Jan 2027 16:30:01
         When she tries to cancel the booking
         Then it is refused with "Too late to cancel online. Please contact the studio."
AC-28.6  Given "Wheel throwing basics" is full, Ana is #1, and it is Tue 12 Jan 2027 16:31
         When Mira cancels Cara's booking
         Then nobody is promoted and the class shows "1 seat left"
AC-28.7  Given the email service is failing when Ana is promoted
         When the promotion happens
         Then Ana still holds the Confirmed booking and the email is retried
AC-28.8  Given "Wheel throwing basics" is full and Ana is #1
         When Mira's cancellation of Cara's booking is stored at Tue 12 Jan 2027 16:29:59
         Then Ana holds a Confirmed booking and her entry is Promoted
AC-28.9  Given "Wheel throwing basics" is full and Ana is #1
         When Mira's cancellation of Cara's booking is stored at Tue 12 Jan 2027 16:30:00
         Then nobody is promoted, the class shows "1 seat left"
         And by 16:35 Ana's entry is Not promoted and was never Promoted
```

## US-29 [Must] As ROLE-customer on a waitlist, I want to know when the waitlist closes without a seat for me, so that I can make other plans. Traces: FR-26, FR-29, FR-45, FR-46, FR-50, RULE-08, Q-05, Q-06

**Acceptance criteria**
```gherkin
AC-29.1  Given Ana and Ben are waiting for "Wheel throwing basics"
         When its promotion cut-off, Tue 12 Jan 2027 16:30, has passed by 5 minutes
         Then both entries are Not promoted
         And each receives a "No seat came free" email
AC-29.2  Given the "Wheel throwing basics" waitlist closed and Cara's booking was cancelled at 17:00
         When Dan books it at 17:05
         Then Dan holds a Confirmed booking
AC-29.3  Given Ana's entry became Not promoted
         When she opens My bookings
         Then the entry appears under past items as "Waitlist closed, no seat"
AC-29.4  Given Ana is #1 on the "Wheel throwing basics" waitlist, a seat came free at Tue 12 Jan 2027 16:31, and the waitlist-closure job has not yet run
         When Ana books the free seat at 16:31
         Then she holds a Confirmed booking and her entry is Not promoted
         And she receives a "Booking confirmed" email and no "No seat came free" email
```

## US-30 [Must] As ROLE-teacher, I want to change a class's capacity, so that I can add wheels or reduce places without overbooking. Traces: FR-61, FR-62, RULE-10, RULE-13, Q-07

**Acceptance criteria**
```gherkin
AC-30.1  Given "Wheel throwing basics" has 8 of 8 booked, with Ana #1, Ben #2 and Cara #3 waiting, before the cut-off
         When Mira raises its capacity to 10
         Then Ana and Ben hold Confirmed bookings and each is emailed
         And Cara is #1
AC-30.2  Given "Wheel throwing basics" has 8 Confirmed bookings
         When Mira sets its capacity to 7
         Then it is refused with "8 people are booked. Lowest allowed: 8"
AC-30.3  Given "Wheel throwing basics" has 8 Confirmed bookings
         When Mira sets its capacity to 8
         Then the capacity is saved
AC-30.4  Given Ana is signed in as a customer
         When she submits a capacity change
         Then it is refused and the capacity is unchanged
```

## US-31 [Must] As ROLE-teacher or ROLE-admin, I want to cancel a class, so that customers know it isn't happening and nobody turns up. Traces: FR-04, FR-51, FR-63, FR-67, RULE-10, RULE-11, Q-07, Q-06

**Acceptance criteria**
```gherkin
AC-31.1  Given "Wheel throwing basics" has 8 Confirmed bookings and 2 Waiting entries
         When Mira cancels it after confirming "Cancel Wheel throwing basics? 8 booked and 2 waiting people will be emailed."
         Then the class is Cancelled and all 10 bookings and entries are Cancelled by studio
         And each of the 10 customers receives a "Class cancelled" email
AC-31.2  Given "Wheel throwing basics" is Cancelled and has not started
         When a visitor opens the schedule
         Then it is shown as "Cancelled" with no booking or waitlist option
AC-31.3  Given "Wheel throwing basics" started 5 minutes ago
         When Mira tries to cancel it
         Then it is refused because the class has started
AC-31.4  Given Ana is signed in as a customer
         When she submits a class cancellation
         Then it is refused and the class stays Scheduled
AC-31.5  Given Ana and Ben held Confirmed bookings for "Pinch pots" and Cara had cancelled hers, and Mira then cancelled the class
         When Mira opens its roster
         Then it shows Ana Ruiz and Ben Okafor as booked when the class was cancelled, with email, booking time and, where given, phone
         And Cara is not shown
         And when Ana, signed in as a customer, requests that roster, access is refused and no names are returned
```

## US-32 [Must] As ROLE-teacher, I want to see a class's waitlist in order, so that I know who may get a seat and can answer phone questions. Traces: FR-68, RULE-11

**Acceptance criteria**
```gherkin
AC-32.1  Given Ana is #1 and Ben #2 on the "Pinch pots" waitlist
         When Mira opens the "Pinch pots" roster
         Then the waitlist shows 1 Ana Ruiz, 2 Ben Okafor with email and phone where given
AC-32.2  Given nobody is waiting for "Pinch pots"
         When Mira opens its roster
         Then the waitlist section shows "Nobody is waiting"
AC-32.3  Given Ana is signed in as a customer
         When she requests the "Pinch pots" waitlist
         Then access is refused and no names are returned
AC-32.4  Given Ana was #1 and Ben #2 on the "Pinch pots" waitlist and Cara had left it, and Mira then cancelled the class
         When Mira opens its roster
         Then it shows 1 Ana Ruiz, 2 Ben Okafor as waiting when the class was cancelled, with email and phone where given
         And Cara is not shown
         And when Ana, signed in as a customer, requests that waitlist, access is refused and no names are returned
```

## US-33 [Must] As ROLE-teacher, I want to mark who attended, so that the studio knows whom to collect payment from and who did not show. Traces: FR-69, FR-70, RULE-12, ASSUMPTION-12

**Rules → examples**
- RULE-12 from start until 7 days after; changeable in the window.
  - Tue 12 Jan 18:29 → refused; Tue 19 Jan 18:30:00 → allowed; 18:30:01 → refused.

**Acceptance criteria**
```gherkin
AC-33.1  Given "Wheel throwing basics" started at Tue 12 Jan 2027 18:30 and it is 19:00
         When Mira marks Ana Attended and Ben No-show
         Then the roster shows Ana "Attended" and Ben "No-show"
AC-33.2  Given Ben is marked No-show and it is Wed 13 Jan 2027
         When Mira changes Ben to Attended
         Then the roster shows Ben "Attended"
AC-33.3  Given it is Tue 12 Jan 2027 18:29
         When Mira tries to mark attendance for "Wheel throwing basics"
         Then it is refused with "You can mark attendance from 6:30 PM EST"
AC-33.4  Given it is Tue 19 Jan 2027 18:30:00
         When Mira marks Ana Attended
         Then the mark is saved
AC-33.5  Given it is Tue 19 Jan 2027 18:30:01
         When Mira tries to change Ana's mark
         Then it is refused because the 7-day window has ended
AC-33.6  Given Ana is signed in as a customer
         When she submits an attendance mark for herself
         Then it is refused and no mark changes
AC-33.7  Given a started class has no Confirmed bookings
         When Mira opens its attendance
         Then she sees "Nobody was booked on this class"
AC-33.8  Given a class started Tue 9 Mar 2027 at 6:30 PM EST and Ana held a Confirmed booking
         When Mira marks Ana Attended at Tue 16 Mar 2027 6:30:00 PM EDT and then tries to change the mark at 6:30:01 PM EDT
         Then the first mark is saved and the change is refused because the 7-day window has ended
```

---

## Slice 4: account and privacy

## US-25 [Must] As ROLE-customer, I want to correct my name and phone number, so that the studio holds accurate details. Traces: FR-23, BR-08

**Acceptance criteria**
```gherkin
AC-25.1  Given Ana is signed in
         When she changes her phone to 555-0142 and saves
         Then her account shows 555-0142 and the roster of her booked classes shows the new number
AC-25.2  Given Ana is signed in
         When she saves an empty name
         Then nothing is saved and the name shows "Enter your name"
AC-25.3  Given Ben is signed in
         When he submits a change to Ana's account
         Then he gets "Not found" and Ana's details are unchanged
```

## US-34 [Should] As ROLE-customer, I want to change my email address, so that studio messages reach my current inbox. Traces: FR-24, FR-21, FR-25

**Acceptance criteria**
```gherkin
AC-34.1  Given Ana is signed in
         When she changes her email to ana.ruiz@example.com
         Then a confirmation link is sent to ana.ruiz@example.com and her account keeps ana@example.com
AC-34.2  Given Ana opens that confirmation link within 24 hours
         When the link is used
         Then she signs in with ana.ruiz@example.com from then on
AC-34.3  Given Ben has an Active account with ben@example.com
         When Ana changes her email to ben@example.com
         Then it is refused with "This email address is already in use"
AC-34.4  Given Ben is signed in
         When he submits an email change for Ana's account
         Then he gets "Not found", Ana's email is unchanged and no confirmation link is sent
AC-34.5  Given Ana asked to change her email to ana.ruiz@example.com less than 24 hours ago and has not confirmed it
         When her password is set through a reset link, or changed while she is signed in
         Then the email-change link no longer works and her address is still ana@example.com
AC-34.6  Given someone signed up as a customer with ana.ruiz@example.com and has not used the link
         When Ana changes her email to ana.ruiz@example.com
         Then a confirmation link is sent to that address and the other sign-up stays until Ana confirms
         When she confirms the change
         Then the address is Ana's, and the other sign-up is gone and its link no longer works
         But if a password was set through the sign-up link first, her confirmation is refused with "This email address is already in use" and she keeps ana@example.com
```

## US-35 [Should] As ROLE-customer or staff member, I want to change my password, so that I can replace a weak or shared one. Traces: FR-25, FR-22

**Acceptance criteria**
```gherkin
AC-35.1  Given Ana is signed in on two devices
         When she changes her password after entering the current one
         Then her other session ends and she signs in with the new password
AC-35.2  Given Ana is signed in
         When she enters a wrong current password
         Then the change is refused and her password is unchanged
AC-35.3  Given Ben is signed in
         When he submits a password change for Ana's account
         Then he gets "Not found" and Ana's password is unchanged
```

## US-36 [Must] As ROLE-customer, I want to download my data, so that I can see everything the studio holds about me. Traces: FR-82, FR-35, Q-09

**Acceptance criteria**
```gherkin
AC-36.1  Given Ana has 3 bookings, 1 waitlist entry and 1 attendance mark
         When she downloads her data
         Then she receives a JSON file with her name, email, phone, sign-up date, the 3 bookings, the entry and the mark
AC-36.2  Given Ana has no bookings
         When she downloads her data
         Then the file holds her account details and empty lists
AC-36.3  Given Ben is signed in
         When he requests Ana's data
         Then he gets "Not found"
```

## US-37 [Must] As ROLE-customer, I want to close my account, so that the studio no longer holds my personal data. Traces: FR-49, FR-83, FR-84, FR-85, RULE-18, Q-09, Q-06

**Rules → examples**
- RULE-18 future bookings cancelled regardless of cancel-by; entries Left; identity erased at once.
  - Ana closes Fri 15 Jan 18:00 with a "Pinch pots" booking; Ben waiting → Ben promoted.

**Acceptance criteria**
```gherkin
AC-37.1  Given Ana holds a Confirmed "Pinch pots" booking, Ben is #1 on its waitlist, and it is Fri 15 Jan 2027 18:00
         When Ana closes her account and re-enters her password
         Then her booking is Cancelled by customer and Ben holds a Confirmed booking
         And Ana receives an "Account closed" email and no separate "Booking cancelled" email
         And she is signed out and can't sign in again
AC-37.2  Given Ana closed her account
         When staff open the roster of a past class she attended
         Then the attendance count still includes her mark but shows no name, email or phone
AC-37.3  Given Ana closed her account
         When anyone signs up with ana@example.com
         Then a new, empty account can be created
AC-37.4  Given Ana enters a wrong password when closing her account
         When she confirms
         Then the account stays open
AC-37.5  Given Ben is signed in
         When he requests closure of Ana's account
         Then he gets "Not found" and Ana's account stays open
```

## US-38 [Must] As ROLE-customer, I want my name removed from old booking records after 24 months, so that the studio keeps my data no longer than needed. Traces: FR-86, RULE-17, Q-09

**Acceptance criteria**
```gherkin
AC-38.1  Given Ana attended a class that started on Tue 12 Jan 2027 18:30
         When the daily retention run happens on Sat 13 Jan 2029
         Then that booking and its attendance mark have no link to Ana, and the class's booked and attended counts are unchanged
AC-38.2  Given Ana attended a class that started on Tue 12 Jan 2027 18:30
         When the daily retention run happens on Thu 11 Jan 2029
         Then that booking still shows Ana
AC-38.3  Given Ana attended a class that started on Tue 12 Jan 2027 18:30
         When the daily retention run happens on Fri 12 Jan 2029 at 03:00, before the 24 months have passed
         Then that booking still shows Ana
         And the next daily run, on Sat 13 Jan 2029, removes the link to Ana
```

## US-39 [Must] As ROLE-customer, I want unused accounts deleted after a warning, so that my data doesn't stay forever if I stop coming. Traces: FR-87, FR-88, FR-89, FR-96, RULE-17, RULE-19, Q-09, ASSUMPTION-20

**Rules → examples**
- RULE-17 activity = email confirmation, a sign-in, or a booking created for the account by anyone (customer, staff, promotion), dated when the booking is made.
  - Last activity Mon 1 Feb 2027 → warning Mon 1 Jan 2029 → closed Wed 31 Jan 2029 unless there is activity first.
  - Warned Ana is booked by Mira on Mon 15 Jan 2029 → warning cleared, account and booking kept.

**Acceptance criteria**
```gherkin
AC-39.1  Given Ana last signed in and last booked on Mon 1 Feb 2027
         When the daily run happens on Mon 1 Jan 2029
         Then Ana receives "Your account will be deleted on Wed 31 Jan 2029 unless you sign in or book a class"
AC-39.2  Given Ana was warned on Mon 1 Jan 2029 and has had no activity since
         When the daily run happens on Wed 31 Jan 2029
         Then her account is closed as in US-37 and she receives an "Account closed" email
AC-39.3  Given Ana was warned on Mon 1 Jan 2029 and signed in on Fri 5 Jan 2029
         When the daily run happens on Wed 31 Jan 2029
         Then her account stays Active
AC-39.4  Given Eve last signed up on Mon 4 Jan 2027 and never used her link
         When the daily run happens on Mon 11 Jan 2027
         Then Eve's account no longer exists
AC-39.5  Given Ana was warned on Mon 1 Jan 2029 and has not signed in since
         And Mira booked Ana into a class on Sat 3 Feb 2029 on Mon 15 Jan 2029
         When the daily run happens on Wed 31 Jan 2029
         Then Ana's account stays Active with no deletion date and her booking stays Confirmed
AC-39.6  Given Ana's last sign-in was on Mon 1 Feb 2027 and that day she booked a class taking place on Sat 1 May 2027
         When the daily run happens on Mon 1 Jan 2029
         Then Ana receives the deletion warning, because a booking counts from when it was made, not from its class date
```
