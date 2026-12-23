# Requirements: Studio Booking

IDs never reused. Functional requirements use EARS patterns (requirements-expertise writing-requirements.md). P2, 2026-12-21. Every open question Q-01..Q-13 is answered by the owner (all defaults accepted, 2026-12-21); `Q-nn` references below are for traceability only. Assumptions: `assumptions.md`. Terms: glossary in `01-discovery.md` (statuses in `05-workflows.md`).

P3 (SRS, 2026-12-21) added FR-91..FR-94 and NFR-26..NFR-28 for obligations in `docs/legal/obligations.md` that had no requirement yet; nothing else changed.

A1 fix round 1 (2026-12-21, from `.factory/reports/spec-critic-A1.md`) added FR-95, FR-96 and NFR-29, the time rules below, and edited FR-26, FR-29, FR-49, FR-50, FR-86..FR-88, RULE-08, RULE-12, RULE-17, NFR-04, NFR-22 and NFR-23. MoSCoW priorities are unchanged.

"Staff" means ROLE-admin and ROLE-teacher. "Studio time" is America/New_York (Q-10). "Now" is the server's clock; the browser's clock never decides a deadline.

**Time rules** (apply to every requirement and rule below; NFR-06, ASSUMPTION-35):
1. **One time per write.** When a deadline decides whether a change is allowed (cancel-by, promotion cut-off, class start, attendance window, link expiry), "now" is the server time read by the transaction that stores the change, when it makes the check; the check and the write commit together. No time read earlier in the request is reused. Two requests at the same boundary are each decided by their own transaction's time.
2. **Hours and minutes are elapsed time.** The 24-hour cancel-by, the 2-hour promotion cut-off, class durations and link lifetimes (24 h, 60 min, 72 h) count real elapsed time, so across a daylight-saving change the local clock reading shifts by one hour (RULE-04, RULE-08).
3. **Days and months are calendar time.** The 7-day attendance window, 7-day unconfirmed-account deletion, 30-day inactivity warning, 23-month inactivity period and 24-month retention end at the same local studio time on the target date. If that local time does not exist on the target date (spring-forward gap), it moves forward by the length of the gap (one hour); if it occurs twice (fall-back), the earlier occurrence counts.
4. **A class start must exist exactly once in studio time** (FR-95): a local time skipped by the spring-forward change or repeated by the fall-back change is refused.

## Business requirements
| ID | Requirement | Source |
|---|---|---|
| BR-01 | Anyone can find upcoming classes and their availability without contacting the studio. | Idea; proposal scope 1 |
| BR-02 | Customers book and cancel their own seats within the studio's rules, without contacting the studio. | Idea; proposal scope 2–3; success 1 |
| BR-03 | A class never holds more bookings than its capacity, even under simultaneous requests. | Idea; proposal scope 4; success 2 |
| BR-04 | A seat freed in a full class goes automatically and fairly (first come) to the waitlist. | Idea; proposal scope 5; success 3 |
| BR-05 | Staff publish and manage classes in the app without technical help. | Idea; proposal scope 6; PA-02 |
| BR-06 | Staff know who is booked and record who attended. | Idea; proposal scope 6 |
| BR-07 | Staff handle bookings for customers who phone or call in late. | Q-04, Q-13 |
| BR-08 | Customers' personal data is handled transparently, minimally, securely and only as long as needed, with self-service rights, for US (incl. CA, NY, MI, IN, UT, NJ), EU and UK customers. | Proposal scope 7; Q-09, Q-10; legal pack |
| BR-09 | Every screen meets WCAG 2.2 AA. | Proposal scope 7 |
| BR-10 | Only studio staff reach the back office, and the studio owner manages staff access in the app. | Proposal scope 6; Q-08 |
| BR-11 | Customers learn by email about every change to their bookings and waitlist places. | Q-06 |

## Functional requirements
Priority is MoSCoW. "Stories" lists the stories that implement and test each FR.

### Schedule and class information
| ID | Requirement (EARS) | Priority | Traces to | Stories |
|---|---|---|---|---|
| FR-01 | The system shall show every visitor, without sign-in, a schedule of all Scheduled and Cancelled classes whose start is later than now, in ascending order of start. | Must | BR-01, RULE-15 | US-09 |
| FR-02 | The system shall show for each class on the schedule its title, start date and time, duration, teacher name and availability ("N seats left", "Full" or "Cancelled"). | Must | BR-01, RULE-01 | US-09 |
| FR-03 | While a Scheduled class has 0 seats left, the system shall show it as "Full" and, until its promotion cut-off, offer to join its waitlist. | Must | BR-01, BR-04, RULE-06 | US-09, US-26 |
| FR-04 | While a class is Cancelled and has not started, the system shall show it as "Cancelled" and offer neither booking nor waitlist. | Must | BR-01, RULE-10, Q-07 | US-31 |
| FR-05 | When a visitor opens a class, the system shall show its title, description, start date and time, end time, teacher, availability, price (when set) labelled "Paid at the studio", and the cancel-by time that a booking made now would get. | Must | BR-01, ASSUMPTION-05 | US-10 |
| FR-06 | The system shall show every date and time in studio time with the time-zone abbreviation (e.g., "EST", "EDT"). | Must | BR-01, Q-10, ASSUMPTION-15 | US-09, US-10, US-20 |
| FR-07 | The system shall show a "Demo studio: classes, teachers and people are sample data" notice on every public page. | Must | PA-05, ASSUMPTION-16 | US-09 |
| FR-08 | The system shall provide a privacy notice, terms of booking and an accessibility statement, each linked from the footer of every page. | Must | BR-08, BR-09 | US-07 |

### Customer accounts and sign-in
| ID | Requirement (EARS) | Priority | Traces to | Stories |
|---|---|---|---|---|
| FR-09 | When a visitor submits sign-up with a name, email address, optional phone number and the "I am 18 or older" confirmation that pass the field rules, the system shall create a customer account with status Unconfirmed and no password, and send an email-confirmation link. An Unconfirmed account shall never hold a password or a session. (Changed by CR-2.) | Must | BR-02, RULE-19, ASSUMPTION-01, ASSUMPTION-03 | US-15 |
| FR-10 | If sign-up input fails a field rule or lacks the 18+ confirmation, then the system shall not create an account and shall show a message next to each failing field. | Must | BR-02 | US-15 |
| FR-11 | If a sign-up email address matches an Active customer account or a staff account regardless of letter case, then the system shall not create an account and shall show "An account with this email already exists. Sign in or reset your password." If it matches an Unconfirmed customer account, the system shall replace that account's name, phone number and 18+ confirmation with the new ones, send a new link under FR-14 and answer as for a new sign-up. (Changed by CR-2.) | Must | BR-02, ASSUMPTION-19 | US-15 |
| FR-12 | When the holder of an unused, non-superseded email-confirmation link sets a valid password through it within 24 hours of its sending, the system shall store the password, use up the link and set the account to Active. Opening the link alone shall change nothing. (Changed by CR-2.) | Must | RULE-19 | US-16 |
| FR-13 | If an email-confirmation link is expired, used or superseded, then the system shall say the link no longer works and offer to send a new one. | Must | RULE-19 | US-16 |
| FR-14 | When a new confirmation email is requested for an Unconfirmed account (with an earlier link, by signing up again, or by asking for a password reset), the system shall send a new link and invalidate all earlier links for that account. (Changed by CR-2.) | Must | RULE-19 | US-15, US-16 |
| FR-15 | When a user submits the email address and password of an Active customer account or an Active staff account, the system shall start a session for that user. (Changed by CR-2.) | Must | BR-02, BR-10 | US-02, US-17 |
| FR-16 | If sign-in credentials do not match an account allowed to sign in under FR-15, then the system shall refuse sign-in with "Email or password is incorrect" without saying which part was wrong. | Must | BR-08 | US-02, US-17 |
| FR-17 | If 5 consecutive sign-in attempts for one email address (ignoring letter case) fail within 15 minutes, then the system shall refuse sign-in for that address for 15 minutes and show when it can be tried again. When a password is set through a valid emailed link for that address (sign-up, password reset or staff set-password), the system shall end the refusal at once and disregard the earlier failed attempts, including any that started before the password was set. Asking for a link, or a refused password, shall not end it. (Changed by CR-1.) | Must | BR-08, NFR-12 | US-02, US-06 |
| FR-18 | When a signed-in user signs out, the system shall end the session. | Must | BR-08 | US-02, US-17 |
| FR-19 | When a visitor who is not signed in chooses to book or join a waitlist, the system shall ask them to sign in or sign up and, after sign-in, return them to that class's details. | Must | BR-02 | US-17 |
| FR-20 | When anyone requests a password reset for an email address, the system shall show the same confirmation whether or not an account exists and, for an Active account, send a single-use reset link valid for 60 minutes, or, for an Unconfirmed customer account, a new confirmation link under FR-14. (Changed by CR-2.) | Must | BR-08, ASSUMPTION-21 | US-06, US-16 |
| FR-21 | When a user sets a new password through a valid reset link, the system shall replace the password, invalidate the link, cancel any pending email change and end all of that user's sessions. (Changed by CR-2.) | Must | BR-08 | US-06 |
| FR-22 | The system shall accept new passwords of 15 to 64 characters, apply no composition rules, and reject any password on its blocklist of common and compromised passwords. | Must | BR-08, NFR-10 | US-16, US-06, US-03 |
| FR-23 | When a signed-in customer saves a changed name or phone number, the system shall store the new values. | Must | BR-08 (rectification), Q-10 | US-25 |
| FR-24 | When a signed-in customer changes their email address, the system shall send a confirmation link to the new address and keep the old address until that link is used. | Should | BR-08 | US-34 |
| FR-25 | When a signed-in user changes their password after entering the current one, the system shall store the new password, cancel any pending email change and end their other sessions. (Changed by CR-2.) | Should | BR-08 | US-35 |

### Booking
| ID | Requirement (EARS) | Priority | Traces to | Stories |
|---|---|---|---|---|
| FR-26 | When an Active customer books a Scheduled class that has not started, has at least 1 seat left, and for which they hold no Confirmed booking and no Waiting entry, the system shall create a Confirmed booking for one seat. From the class's promotion cut-off, a Waiting entry does not count as held: if the customer still has one (FR-45 has not yet run), the same operation sets it to Not promoted. | Must | BR-02, RULE-01, RULE-02, RULE-03, RULE-08, Q-11 | US-18, US-29 |
| FR-27 | The system shall never hold more Confirmed bookings for a class than its capacity, including when booking, promotion, cancellation and capacity requests for the class arrive at the same time. | Must | BR-03, RULE-01 | US-19 |
| FR-28 | If a booking request finds 0 seats left, then the system shall refuse it with "This class has just filled up" and, before the promotion cut-off, offer to join the waitlist. | Must | BR-03, RULE-01 | US-19 |
| FR-29 | If a customer requests a booking or waitlist place for a class where they already hold a Confirmed booking, or a Waiting entry before the class's promotion cut-off, then the system shall refuse it and say which one they hold. | Must | RULE-02, RULE-08, Q-11 | US-18, US-29 |
| FR-30 | If someone whose account is Unconfirmed wants to book or join a waitlist, then the system shall ask them to sign in, refuse the sign-in under FR-16, and tell everyone on the sign-in page how to get the link that finishes a sign-up. (Changed by CR-2.) | Must | RULE-19 | US-18, US-26 |
| FR-31 | If a booking request is for a class that has started or is Cancelled, then the system shall refuse it and say why. | Must | RULE-03 | US-18 |
| FR-32 | While a class's cancel-by time has passed, when a customer is about to book it, the system shall state that the booking cannot be cancelled online before the customer confirms. | Must | RULE-04 | US-18 |
| FR-33 | The system shall show a signed-in customer their own Confirmed bookings and Waiting entries for classes that have not started, in start order, each with its cancel-by time or waitlist position. | Must | BR-02, RULE-14 | US-20 |
| FR-34 | The system shall show a signed-in customer their own past and cancelled bookings and ended waitlist entries, newest first, while they are retained under RULE-17. | Must | BR-02, ASSUMPTION-18 | US-20 |
| FR-35 | If a user requests a booking, waitlist entry or customer account that is not their own, then the system shall respond as if it does not exist. | Must | BR-08, RULE-14 | US-20, US-36 |

### Cancellation
| ID | Requirement (EARS) | Priority | Traces to | Stories |
|---|---|---|---|---|
| FR-36 | The system shall set each Confirmed booking's cancel-by time to 24 hours before the class start or, for a booking promoted from the waitlist after that moment, to the promotion cut-off. | Must | RULE-04, RULE-09, Q-04, Q-05 | US-20, US-21, US-28 |
| FR-37 | While now is at or before a booking's cancel-by time, when its customer cancels it, the system shall set it to Cancelled by customer and free its seat. | Must | BR-02, RULE-04, RULE-05 | US-21 |
| FR-38 | If a customer tries to cancel a booking after its cancel-by time, then the system shall refuse with "Too late to cancel online. Please contact the studio." and show the studio's phone number. | Must | RULE-04, Q-04 | US-21 |
| FR-39 | While a class has not started, when staff cancel a customer's Confirmed booking, the system shall set it to Cancelled by staff and free its seat. | Must | BR-07, RULE-05, Q-04 | US-23 |

### Waitlist
| ID | Requirement (EARS) | Priority | Traces to | Stories |
|---|---|---|---|---|
| FR-40 | While a Scheduled class is full and before its promotion cut-off, when an Active customer who holds no Confirmed booking or Waiting entry for it joins its waitlist, the system shall add a Waiting entry after all existing entries and show the customer their position. | Must | BR-04, RULE-06 | US-26 |
| FR-41 | If a waitlist join is requested for a class with at least 1 seat left, then the system shall refuse it and offer to book instead. | Must | RULE-06 | US-26 |
| FR-42 | If a waitlist join is requested at or after the class's promotion cut-off, then the system shall refuse it with "The waitlist for this class has closed." | Must | RULE-08, Q-05 | US-26 |
| FR-43 | When a customer leaves a waitlist, the system shall set their entry to Left and move every later Waiting entry up one position. | Must | RULE-06 | US-27 |
| FR-44 | When a seat is freed before the class's promotion cut-off while the class has Waiting entries, the system shall, in the same operation, turn the earliest Waiting entry into a Confirmed booking and set the entry to Promoted, repeating until no seat is free or no entry is Waiting. | Must | BR-04, RULE-07 | US-28 |
| FR-45 | When a class's promotion cut-off passes, the system shall set its remaining Waiting entries to Not promoted within 5 minutes. | Must | RULE-08, Q-05 | US-29 |
| FR-46 | While a class is past its promotion cut-off and has not started, the system shall offer any free seat for direct booking under FR-26. | Must | RULE-08, Q-05 | US-29 |

### Notifications (Q-06: email only, transactional only)
| ID | Requirement (EARS) | Priority | Traces to | Stories |
|---|---|---|---|---|
| FR-47 | When a booking is confirmed by the customer or by staff, the system shall email the customer the class title, start, teacher and cancel-by time. | Must | BR-11, Q-06 | US-18, US-24 |
| FR-48 | When a Waiting entry is promoted, the system shall email the customer that a seat came free for them, with the class details and the booking's cancel-by time. | Must | BR-11, Q-06 | US-28 |
| FR-49 | When a booking is cancelled by the customer or by staff, the system shall email the customer a cancellation notice, except for cancellations caused by account closure (FR-83), which the account-closed notice of FR-85 covers. | Must | BR-11, Q-06 | US-21, US-23, US-37 |
| FR-50 | When Waiting entries become Not promoted, the system shall email each customer that no seat came free, except a customer whose entry was closed because they booked the class (FR-26). | Must | BR-11, Q-06 | US-29 |
| FR-51 | When a class is cancelled, the system shall email every customer whose booking or Waiting entry it ended. | Must | BR-11, Q-06, Q-07 | US-31 |
| FR-52 | The system shall send staff no email about bookings, cancellations or waitlist changes. | Must | Q-06 | US-23 |
| FR-53 | If sending an email fails, then the system shall retry it and shall keep the booking, cancellation or waitlist change that caused it. | Must | BR-11, NFR-08 | US-28 |

### Staff: classes
| ID | Requirement (EARS) | Priority | Traces to | Stories |
|---|---|---|---|---|
| FR-54 | When staff save a new class whose title, description, start, duration, teacher, capacity and optional price pass the field rules, the system shall create it as Scheduled and show it on the schedule. | Must | BR-05, RULE-13, Q-12 | US-08 |
| FR-55 | If class input fails a field rule or the start is not later than now, then the system shall not save it and shall show a message next to each failing field. | Must | BR-05, RULE-13 | US-08 |
| FR-56 | The system shall offer only Active staff accounts as a class's teacher. | Must | Q-08 | US-08 |
| FR-57 | The system shall show staff a list of classes that have not started, in start order, and of classes that started in the last 30 days, each with confirmed bookings out of capacity, the number waiting and its status. | Must | BR-05, BR-06, ASSUMPTION-29 | US-11 |
| FR-58 | While a class has not started, when staff save a changed title, description, teacher or price, the system shall store the change without emailing customers. | Must | BR-05, Q-07 | US-12 |
| FR-59 | While a class has no Confirmed booking and no Waiting entry, when staff save a changed start or duration, the system shall store the change. | Must | BR-05, Q-07, ASSUMPTION-25 | US-12 |
| FR-60 | If staff change the start or duration of a class that has a Confirmed booking or a Waiting entry, then the system shall refuse and explain that the class must be cancelled and a new one created. | Must | RULE-10, Q-07 | US-12 |
| FR-61 | When staff increase a class's capacity, the system shall store it and fill the new seats from the waitlist under FR-44. | Must | BR-04, RULE-10, Q-07 | US-30 |
| FR-62 | If staff set a capacity below the class's number of Confirmed bookings or outside 1–30, then the system shall refuse and show the lowest allowed value. | Must | BR-03, RULE-10, RULE-13 | US-30 |
| FR-63 | While a class has not started, when staff confirm its cancellation, the system shall set the class to Cancelled and set its Confirmed bookings and Waiting entries to Cancelled by studio. | Must | BR-05, RULE-10, Q-07 | US-31 |
| FR-64 | When staff copy a class, the system shall open a new-class form prefilled with its title, description, duration, teacher, capacity and price, with the start left empty. | Should | BR-05, ASSUMPTION-05 | US-13 |
| FR-65 | While no booking and no waitlist entry has ever existed for a class, when staff delete it, the system shall remove it. | Should | Q-07 | US-14 |
| FR-66 | If staff try to delete a class that has or had a booking or waitlist entry, then the system shall refuse and offer to cancel the class instead. | Should | Q-07 | US-14 |
| FR-95 | If staff save a class start whose local studio time does not exist on that date (skipped when clocks go forward) or occurs twice (repeated when clocks go back), then the system shall not save the class and shall say why and ask for another time. (Added A1 fix round 1.) | Must | BR-05, RULE-13, time rule 4 | US-08, US-12 |

### Staff: rosters, attendance and bookings for customers
| ID | Requirement (EARS) | Priority | Traces to | Stories |
|---|---|---|---|---|
| FR-67 | When staff open a class, the system shall show its roster: for each Confirmed booking the customer's name, email, phone and booking time. | Must | BR-06, RULE-11 | US-22 |
| FR-68 | When staff open a class that has Waiting entries, the system shall show them in position order with each customer's name, email and phone. | Must | BR-06, RULE-11 | US-32 |
| FR-69 | While now is between a class's start and 7 days after it, the system shall let staff mark each Confirmed booking Attended or No-show and change that mark. | Must | BR-06, RULE-12 | US-33 |
| FR-70 | If staff try to mark attendance before a class starts or more than 7 days after its start, then the system shall refuse and say when marking is possible. | Must | RULE-12 | US-33 |
| FR-71 | When staff search customers with at least 3 characters of a name or email address, the system shall list at most 10 matching Active customer accounts with name and email. | Should | BR-07, RULE-16, Q-13 | US-24 |
| FR-72 | When staff book a seat or a waitlist place for a selected customer, the system shall apply the same rules as the customer's own request (FR-26 to FR-32, FR-40 to FR-42). | Should | BR-07, RULE-16, Q-13 | US-24 |

### Staff accounts
| ID | Requirement (EARS) | Priority | Traces to | Stories |
|---|---|---|---|---|
| FR-73 | When the system starts with no Active admin account, the system shall create an Invited admin account for the email address in the operator's configuration (or reuse it if it already exists as Invited) and send it a new set-password link valid for 72 hours. If the configured address fails the field rules, the system shall invite nobody and log an error without the address (CR-1). | Must | BR-10, PA-02 | US-01 |
| FR-74 | When an admin creates a staff account with a name, email address and role (Admin or Teacher), the system shall create it as Invited and email a set-password link valid for 72 hours. | Must | BR-10, Q-08 | US-03 |
| FR-75 | When an Invited staff member sets a password through a valid set-password link, the system shall set the account to Active. | Must | BR-10 | US-03, US-01 |
| FR-76 | If a new staff account's email address matches any existing account regardless of letter case, then the system shall refuse it. | Must | BR-10, ASSUMPTION-04 | US-03 |
| FR-77 | When an admin deactivates a staff account, the system shall end its sessions, refuse its sign-ins, and erase its email address and password while keeping its name on its classes. | Must | BR-10, Q-08, Q-09 | US-04 |
| FR-78 | If an admin tries to deactivate their own account, the last Active admin, or a staff member who teaches a Scheduled class that has not started, then the system shall refuse and say why. | Must | BR-10, RULE-20 | US-04 |
| FR-79 | When an admin changes a staff member's role, the system shall apply the new role from that member's next request. | Should | Q-08 | US-05 |
| FR-80 | If an admin's role change would leave no Active admin, then the system shall refuse it. | Should | RULE-20 | US-05 |
| FR-81 | If a visitor or customer requests a staff function, or a teacher requests staff-account management, then the system shall refuse it without revealing data. | Must | BR-10, Q-08 | US-02, US-03 |

### Privacy and retention
| ID | Requirement (EARS) | Priority | Traces to | Stories |
|---|---|---|---|---|
| FR-82 | When a signed-in customer requests their data, the system shall provide a JSON file containing their account details, bookings, waitlist entries and attendance marks. | Must | BR-08, Q-09 | US-36 |
| FR-83 | When a customer confirms account closure by re-entering their password, the system shall cancel their Confirmed bookings for classes that have not started (whatever the cancel-by time) and set their Waiting entries to Left, freeing seats under FR-44. | Must | BR-08, RULE-18, Q-09 | US-37 |
| FR-84 | When a customer account is closed, the system shall erase its name, email, phone and password, end its sessions, and keep its past bookings and attendance marks without any link to a person. | Must | BR-08, RULE-18, Q-09 | US-37 |
| FR-85 | When a customer account is closed (by the customer or for inactivity), the system shall email an account-closed notice to the address held before erasure. | Must | BR-11, Q-06 | US-37, US-39 |
| FR-86 | The system shall, once a day, remove the customer identity from bookings, waitlist entries and attendance marks of every class whose start plus 24 calendar months (time rule 3) is earlier than the time of the run. | Must | BR-08, RULE-17, Q-09 | US-38 |
| FR-87 | When 23 calendar months have passed since a customer account's last activity (RULE-17: the latest of its email confirmation, its last sign-in and the creation of its last booking by anyone), the system shall email a warning that the account will be deleted in 30 days unless the customer signs in or a booking is made for them. | Must | BR-08, RULE-17, Q-09 | US-39 |
| FR-88 | When 30 days have passed since an inactivity warning without any activity (RULE-17), the system shall close the account under FR-83, FR-84 and FR-85. | Must | BR-08, RULE-17, Q-09 | US-39 |
| FR-89 | The system shall delete each Unconfirmed customer account 7 days after its latest sign-up (FR-11). (Changed by CR-2.) | Must | BR-08, RULE-19, ASSUMPTION-20 | US-39 |
| FR-90 | The system shall show staff customers' personal data only on class rosters, waitlists and the customer search of FR-71, and shall provide no customer list or export. | Must | BR-08, Q-08 | US-22 |
| FR-96 | When a warned customer account has activity (RULE-17: the customer signs in, or a booking is created for the account by the customer, by staff or by promotion), the system shall clear its deletion date, return it to Active and keep its bookings. (Added A1 fix round 1.) | Must | BR-08, RULE-17, Q-09 | US-39 |

### Legal page content and email identification (added at P3 from `docs/legal/obligations.md`)
| ID | Requirement (EARS) | Priority | Traces to | Stories |
|---|---|---|---|---|
| FR-91 | The system shall provide a privacy notice that states: the studio's identity and contact details; for each category of personal data (account, bookings and waitlist entries, attendance marks, email records, technical logs) its purpose, lawful basis and retention period; the recipients and processors; that no personal data is sold or shared and no tracking or advertising technology is used; which cookies are set and why; how a customer corrects, downloads and deletes their data in the app and how to make any other request; how the site responds to browser Do Not Track signals; how customers are told about material changes; that accounts are for adults 18 or older; and its effective date. | Must | BR-08, NFR-23, obligations L-01, L-08, L-13, L-28, L-33, L-39 | US-40 |
| FR-92 | The system shall provide terms of booking that state: the studio's identity, address and contact details; that booking online costs nothing and the class price is paid at the studio; one seat per customer per class; the cancel-by rule with a worked example and that later cancellations go through the studio by phone; that no fee is charged for a late cancellation or a no-show; the waitlist and automatic-seat rules including the 2-hour cut-off; what happens when the studio cancels a class; and that no separate cooling-off period applies to a booking for a dated class; and that contain no blanket liability exclusion, sweeping indemnity or "void where prohibited" clause. | Must | BR-02, RULE-04..RULE-10, ASSUMPTION-32, obligations L-01, L-08, L-20, L-26, L-41 | US-40 |
| FR-93 | The system shall provide an accessibility statement that states the target standard (WCAG 2.2 AA), the date and method of the last accessibility test, known limitations with workarounds, and the studio's email address and phone number for reporting a barrier with the reply time. | Must | BR-09, ASSUMPTION-31, obligations L-04, L-10, L-16 | US-40 |
| FR-94 | The system shall send every email with a sender name that identifies the studio, a subject line that names the event and the class or account it concerns, a body limited to that event (no promotional content), and a footer with the studio's name and postal address. | Must | BR-11, ASSUMPTION-17, obligation L-03 | US-18 |

## Field rules
| Field | Rule |
|---|---|
| Customer / staff name | Required; 1–100 characters after trimming spaces |
| Email address | Required; valid email syntax; an address being stored (sign-up, staff invitation, email change, first admin in the configuration) needs a domain with a dot and at least 2 characters after the last dot (`name@example.com`, not `name@example`) and only ASCII characters, so no accented or non-Latin letters (CR-1); at most 254 characters; unique across all accounts ignoring letter case |
| Phone (customer) | Optional; 7–20 characters of digits, spaces, `+`, `-`, `(`, `)` |
| Password | 15–64 characters; any characters incl. spaces; not on the blocklist (NFR-10) |
| 18+ confirmation | Required checkbox at sign-up, unticked by default |
| Class title | Required; 3–80 characters |
| Class description | Required; 10–1,000 characters |
| Class start | Required; date and time in studio time, in 5-minute steps; later than now; must exist exactly once in studio time (FR-95): 2027 examples refused are Sun 14 Mar 02:00–02:55 (skipped, "This time doesn’t exist on Sun 14 Mar 2027 because clocks go forward at 2:00 AM. Choose another time.") and Sun 7 Nov 01:00–01:55 (repeated, "This time happens twice on Sun 7 Nov 2027 because clocks go back at 2:00 AM. Choose another time.") |
| Class duration | Required; 30 minutes to 8 hours in 15-minute steps (ASSUMPTION-06) |
| Capacity | Required; whole number 1–30, and not below Confirmed bookings (ASSUMPTION-06) |
| Price | Optional; 0.00–999.99 US dollars (ASSUMPTION-11) |
| Teacher | Required; an Active staff account |
| Staff role | Admin or Teacher |

## Business rules
RULE-01..RULE-15 carry over from discovery unchanged; RULE-16..RULE-20 are new in P2. Times are studio time.

| ID | Rule | Examples (incl. boundaries) |
|---|---|---|
| RULE-01 | Seats left = capacity − Confirmed bookings, never below 0. A booking is confirmed only if a seat is free at the moment it is stored. | Capacity 8, 7 booked: Ana books → 0 left, "Full". 1 left, Ana and Ben book in the same second → exactly one Confirmed, the other gets "This class has just filled up". |
| RULE-02 | A customer holds at most one Confirmed booking or one Waiting entry per class, never both; a booking is one seat (Q-11). | Ana booked on Tue's class books again → "You're already booked for this class". |
| RULE-03 | Booking is open while the class is Scheduled and has not started. | Seat free, Ana books Tue 18:10 for 18:30 → Confirmed. At 18:30:00 → refused "This class has already started". |
| RULE-04 | Cancel-by time = class start − 24 elapsed hours; cancelling at exactly the cancel-by time is allowed (Q-04). | Class Sat 16 Jan 2027 10:00: Fri 15 Jan 10:00:00 → allowed; 10:00:01 → refused. Class Sun 14 Mar 2027 10:00 EDT → cancel by Sat 13 Mar 09:00 EST. Class Sun 7 Nov 2027 10:00 EST → cancel by Sat 6 Nov 11:00 EDT. |
| RULE-05 | In the app only the booking's customer cancels it (until its cancel-by time); staff may cancel any Confirmed booking until the class starts (Q-04). | Ana phones Fri 18:00 about Sat 10:00; Mira cancels it → "Cancelled by staff". |
| RULE-06 | A customer may join a waitlist only while the class is Scheduled, full and before its promotion cut-off. Order is by join time; customers see their own position, may leave any time, and rejoin at the back. | Ana joins 09:00 (#1), Ben 09:05 (#2); Ana leaves → Ben #1; Ana rejoins → #2. |
| RULE-07 | While anyone is Waiting and the cut-off has not passed, a freed seat goes to the earliest Waiting entry in the same operation and is never offered to anyone else. Invariant: before the cut-off a class never has both a free seat and a Waiting entry. | Cara cancels while Ana is #1 → Ana Confirmed, Ben #1, seats left 0. Cara cancels as Dan presses Book → Ana gets the seat; Dan sees "Full". Capacity 8 → 10 with 3 waiting → first two Confirmed, third #1. |
| RULE-08 | Promotion cut-off = class start − 2 elapsed hours (Q-05; time rule 2). A seat freed by a transaction whose time (time rule 1) is before the cut-off promotes; at or after it, nobody is promoted. At the cut-off the waitlist closes: remaining entries become Not promoted (emailed, FR-45, FR-50); later free seats are open to anyone until start. From the cut-off a Waiting entry no longer blocks its own customer from booking a free seat; booking closes that entry as Not promoted without the "No seat came free" email (FR-26, FR-29, FR-50). | Class 18:30, cut-off 16:30: seat freed 16:15 → first waiting customer promoted; freed 16:29:59 → promoted; freed 16:30:00 → nobody promoted; freed 16:31 → nobody promoted, seat bookable by anyone, incl. Ana who is still listed as Waiting at 16:32. DST: class Sun 14 Mar 2027 4:00 AM EDT → cut-off 1:00 AM EST (not "2:00 AM", which doesn't exist that day). |
| RULE-09 | A booking promoted after its class's 24-hour mark gets the promotion cut-off as its cancel-by time (Q-05). | Promoted Mon 20:00 for Tue 18:30 → cancel by Tue 16:30. Promoted Sun 20:00 for Tue 18:30 → cancel by Mon 18:30 (normal rule). |
| RULE-10 | Changes to a class (Q-07): cancel any time before start (bookings and entries → Cancelled by studio, emails); title, description, teacher, price change any time without emails; start and duration only while no Confirmed booking and no Waiting entry exists; capacity up fills from the waitlist; capacity never below Confirmed bookings; delete only if no booking or entry ever existed. | 8 booked: capacity 6 → refused "Lowest allowed: 8". Start moved with 1 Waiting entry → refused. |
| RULE-11 | Rosters show staff each Confirmed customer's name, email, phone and booking time, and the waitlist in order (Q-08). | Tue class: roster lists 8 people; waitlist lists Ana #1, Ben #2. |
| RULE-12 | Attendance: each Confirmed booking can be marked Attended or No-show from class start until 7 calendar days after, at the same local studio time (time rule 3), both ends included; marks can be changed in that window; no automatic consequence (ASSUMPTION-12). | Class Tue 12 Jan 18:30: 18:29 → refused; Wed → Ana Attended; Tue 19 Jan 18:30:00 → still allowed; 18:30:01 → refused. DST: class Tue 9 Mar 2027 6:30 PM EST → window ends Tue 16 Mar 2027 6:30 PM EDT (167 elapsed hours); 6:30:01 PM EDT → refused. |
| RULE-13 | A class is a single session (Q-12) with the fields and limits in Field rules; its start is later than now when created. | Start yesterday → "Choose a start time in the future". Capacity 31 → "Capacity must be 1 to 30". |
| RULE-14 | Customers see only their own bookings, waitlist entries and account; no customer's name is shown to visitors or other customers. | Ben opens Ana's booking address → "Not found". |
| RULE-15 | The public schedule lists classes from now on in start order; a class leaves it at its start time (ASSUMPTION-07). | 18:29 listed; 18:30 not listed. |
| RULE-16 | Staff (Admin and Teacher) may book a free seat or a waitlist place for an existing Active customer picked by name or email, under RULE-01..08; the customer gets the usual email; staff cannot create customer accounts (Q-13). | Mira books Ana into Sat's class → Ana gets "Booking confirmed". Mira searches "Zed" (no account) → no results; no "create" option. |
| RULE-17 | Retention (Q-09): bookings, waitlist entries and attendance marks keep the customer's identity for 24 calendar months after the class start, then are anonymised by the first daily run after that moment. **Activity** of a customer account is its email confirmation, a sign-in by the customer, or the creation of a booking for the account by anyone (the customer, staff under FR-72, or promotion under FR-44), dated when the booking is created, not when its class takes place (ASSUMPTION-36). An account whose last activity is 23 calendar months old gets a warning email with a deletion date 30 days later; any activity before that date clears the warning (FR-96); otherwise the account is closed on that date. Unconfirmed accounts are deleted 7 days after their latest sign-up (FR-11, ASSUMPTION-20). | Class Tue 12 Jan 2027 18:30 → anonymised by the first daily run after Fri 12 Jan 2029 18:30 (a run at 03:00 on 12 Jan 2029 leaves it; the run on Sat 13 Jan 2029 anonymises it). Last activity Mon 1 Feb 2027 (a sign-in, and a booking made that day for a class on Sat 1 May 2027) → warning Mon 1 Jan 2029 → closed Wed 31 Jan 2029 if no activity. Warned Ana is booked by Mira on Mon 15 Jan 2029 → warning cleared, account stays Active. |
| RULE-18 | Closing an account (Q-09) cancels all future Confirmed bookings regardless of cancel-by time, sets Waiting entries to Left, erases name, email, phone and password at once, and keeps past records without identity. | Ana closes her account Fri 18:00 with a Sat 10:00 booking → booking cancelled; the first waiting customer promoted. |
| RULE-19 | A customer must confirm their email address, by choosing a password through the emailed link, before signing in, booking or joining a waitlist; confirmation links are single-use and valid 24 hours; a new link supersedes old ones (ASSUMPTION-03, ASSUMPTION-21). (Changed by CR-2.) | Link sent Mon 10:00:00, password set through it: Tue 09:59:59 → account Active; Tue 10:00:00 → "This link has expired", account still Unconfirmed. |
| RULE-20 | There is always at least one Active admin. An admin cannot deactivate themselves; a staff member who teaches a Scheduled class that has not started cannot be deactivated until the class is reassigned or cancelled; deactivation is permanent (ASSUMPTION-28). | Olu (only admin) deactivates Olu → refused. Mira teaches Sat's class → deactivation refused "Mira Chen teaches 3 upcoming classes". |

## Non-functional requirements (ISO/IEC 25010 checklist, nfr-catalogue.md)
Reference data set ("10× volumes"): 3,000 customer accounts, 8,000 classes, 72,000 bookings, 5,000 waitlist entries (10× the Q-03 yearly volumes, with headroom for the 24-month retention).

| ID | Characteristic | Requirement (number + conditions) | Verified by |
|---|---|---|---|
| NFR-01 | Performance efficiency | API reads p95 < 500 ms and writes p95 < 800 ms with 50 concurrent virtual users for 10 minutes against the 10× data set, on a host with 2 vCPU and 4 GB RAM | G8 load test |
| NFR-02 | Performance efficiency | Schedule, class details and My bookings: LCP ≤ 2.5 s, INP ≤ 200 ms, CLS ≤ 0.1 in Lighthouse mobile emulation (lab; no field data exists in the pilot) | G8 Lighthouse run |
| NFR-03 | Functional correctness (concurrency) | With 1 seat left, 20 simultaneous booking requests from 20 different customers give exactly 1 Confirmed booking and 19 refusals, in each of 50 repeated runs | Automated concurrency test (slice 2) |
| NFR-04 | Functional correctness (concurrency) | 200 mixed operations on one class from 30 customers and 2 staff in parallel, in each of 20 runs. **Mix:** customer book, customer cancel, staff cancel (FR-39), staff book for a customer (FR-72, while Should story US-24 is in scope), join, leave, capacity change, account closure (FR-83), and the waitlist-closure job (FR-45) firing at the promotion cut-off, which the test places inside the run so that promotion (FR-44) races with it; in 10 of the 20 runs a class cancellation (FR-63) is also issued mid-run. **Invariants, checked at the end of every run and on at least 20 consistent database snapshots taken during it:** Confirmed ≤ capacity; before the cut-off no free seat while an entry is Waiting; waitlist positions 1..n with no gaps in join-time order; each customer with at most one Confirmed booking or Waiting entry; every promotion in join-time order; no Confirmed booking and no Waiting entry on a Cancelled class; every waitlist entry that left Waiting ended in exactly one of Promoted, Not promoted, Left or Cancelled by studio (one terminal status, set once); no promotion committed at or after the cut-off. "Before the cut-off" is evaluated on the server time of the committing transaction (time rule 1) | Automated concurrency test (slice 3; account closure joins the mix when US-37 is built in slice 4) |
| NFR-05 | Reliability | Submitting the same book, cancel, join or leave action twice within 2 seconds changes state once and shows no error page | API + E2E test |
| NFR-06 | Functional correctness (time) | Cancel-by, promotion cut-off, attendance window, inactivity and retention dates are computed on the server from studio time under the time rules (elapsed hours, calendar days and months, one server time per write) and tested at −1 s, 0 s and +1 s around each boundary, including the 2027 DST changes (14 Mar, 7 Nov) | Unit tests |
| NFR-07 | Reliability | Pilot: single host, best-effort availability. Daily database backup (RPO ≤ 24 h); restore to a working app in ≤ 2 h (RTO) proven in the restore drill | Deploy-prep restore drill |
| NFR-08 | Reliability | A failed email is retried at least 5 times over 24 hours with increasing delays; final failure is logged for the operator; no email failure undoes the change that triggered it | Integration test |
| NFR-09 | Reliability | Waitlist closure runs within 5 minutes after each cut-off; retention and inactivity jobs run daily; after downtime, missed jobs run within 5 minutes of start-up | Integration test |
| NFR-10 | Security (authentication) | Passwords follow NIST SP 800-63B-4 §3.1.1.2: 15–64 characters, no composition rules, checked against a bundled blocklist of at least 10,000 common and compromised passwords (no external call); stored only as a salted adaptive hash (OWASP Password Storage Cheat Sheet) | Unit test + code review (G9) |
| NFR-11 | Security (sessions) | Session cookie HttpOnly, SameSite=Lax, Secure whenever served over HTTPS; session ID renewed at sign-in; CSRF protection on every state-changing request; sessions end after 60 minutes idle or 12 hours in total (ASSUMPTION-22) | Security tests (G4/G9) |
| NFR-12 | Security (abuse) | Sign-in limited to 5 consecutive failures per email address per 15 minutes (FR-17) and 30 attempts per IP address per 15 minutes; password-reset requests limited to 5 per email address per hour; confirmation emails, sign-ups included, limited to 5 per mailbox per hour, where the part of the address from a "+" to the "@" is ignored for counting (CR-2). The sixth request within an hour gets the same answer as the fifth, but stores and sends nothing | API tests |
| NFR-13 | Security (authorisation) | Every endpoint enforces role and ownership on the server; every `own` or role-restricted cell of the permission matrix has an automated negative test | G4 |
| NFR-14 | Security (accountability) | Classes, bookings, waitlist entries, attendance marks and staff accounts record created and last-changed time and actor (user ID or "system"); each booking and entry status change keeps who and when | Integration test |
| NFR-15 | Security / privacy | No scripts, fonts, images or trackers are loaded from other origins; Content-Security-Policy restricts sources to the app's own origin; only strictly necessary cookies are set (ASSUMPTION-13) | E2E network check + header test |
| NFR-16 | Privacy | Application logs contain no passwords, tokens, names, email addresses or phone numbers (user IDs only) and are kept 30 days | Log test + config review |
| NFR-17 | Privacy | Erased personal data is gone from the live database at closure and from all backups within 30 days (backup retention ≤ 30 days); a restore re-applies closures recorded after the backup from a log that holds account IDs only | Restore drill |
| NFR-18 | Interaction capability (accessibility) | WCAG 2.2 AA on every screen: 0 axe-core violations (WCAG A/AA tags) in each state (loading, empty, error, populated); keyboard-only completion of sign up, book, cancel, join waitlist, create class and mark attendance; results announced to screen readers (SC 4.1.3); target size ≥ 24×24 CSS px (SC 2.5.8); reflow at 320 CSS px with no horizontal scroll | G7 + a real screen reader run by a tool: NVDA with Chromium on a hosted Windows machine, on every pull request that changes the pages; an agent reads what was spoken. Known limits, stated in the accessibility statement: not checked with VoiceOver or another screen reader, nor by a person who uses one (CR-2) |
| NFR-19 | Compatibility | Latest two major versions of Chrome, Edge, Firefox and Safari on desktop, Safari on iOS and Chrome on Android; viewport widths 320–1440 px | Playwright browser projects |
| NFR-20 | Interaction capability (learnability) | In UAT the studio-owner persona creates a class, cancels a booking for a customer and marks attendance with no help other than the staff user guide; the customer persona goes from the schedule to a confirmed booking (incl. sign-up and email confirmation) in ≤ 5 minutes with no help | UAT script |
| NFR-21 | Flexibility | The whole app runs with one `docker compose up` on the owner's Mac (Apple silicon), configured only by environment variables, with no paid or external service; email goes to a local test mailbox (ASSUMPTION-14) | Deploy-prep rehearsal |
| NFR-22 | Maintainability | Module-boundary and architecture checks (backend ArchUnit and Spring Modulith; frontend Sheriff boundaries and architecture rules) report 0 violations. **Backend** (JaCoCo, unit and integration runs merged, generated mappers excluded): line coverage ≥ 70% for the whole code base and ≥ 80% for each `*Service` class. **Frontend** (Vitest, generated API client excluded): statements ≥ 70%, lines ≥ 70%, branches ≥ 60%, functions ≥ 60% overall, and line coverage ≥ 80% for each store and service file. Figures from pack #1's gate contract (`stacks/angular-spring-postgres/templates/app`: `backend/pom.xml` JaCoCo check, `frontend/angular.json` coverageThresholds, `scripts/gate.sh` G3/G4, read 2026-12-21); slice 0 confirms they are unchanged in `stack.lock.yaml` | G2 (boundaries), G3 (frontend coverage), G4 `mvn verify` (backend coverage) |
| NFR-23 | Compliance | The privacy notice is shown (linked) on the sign-up form before an account is created and covers the GDPR Art. 13 items; privacy notice, terms and accessibility statement carry a "draft, needs legal review" note until a lawyer reviews them. The three drafts are written in slice 2 with US-40, before sign-up is built; P13 only re-checks them against the built app | E2E (AC-07.2, AC-15.5, AC-40.1..4) in slice 2; legal compliance checklist re-check (P13) |
| NFR-24 | Security (transport) | When served on any host other than localhost, all traffic uses HTTPS with HSTS (max-age ≥ 1 year) | Deploy-prep header test |
| NFR-25 | Safety | Not applicable: the app controls no physical equipment and gives no health or safety instructions beyond class descriptions | n/a (stated) |
| NFR-26 | Security (incident response; added P3) | The runbook contains (a) an information-security programme summary sized for a small business (NY GBL §899-bb): named security coordinator, risk review at every release (G9 security review), staff offboarding through FR-77, a check of every service provider before it receives personal data, and secure disposal per RULE-17, NFR-17 and NFR-28; and (b) a breach-response procedure: who decides, how affected accounts are identified, notice to affected people no later than 30 days after discovery (NY GBL §899-aa; sooner where another applicable law requires), regulator notices for New York (Attorney General, Department of State, State Police; consumer reporting agencies above 5,000 residents), New Jersey (State Police before customers) and California (Attorney General sample notice above 500 residents), the voluntary 72-hour GDPR standard (Q-10), and a customer message that asks people to change their password. Every item in (a) and (b) present; one tabletop run recorded with its date and findings | Release-audit document check (G10) + tabletop at deploy-prep |
| NFR-27 | Privacy (sample data; added P3) | Every seed, fixture, demo, screenshot and documentation example uses fictional names, email addresses only on RFC 2606 reserved domains (example.com, example.net, example.org) and phone numbers only in 555-0100 to 555-0199; an automated scan of seed and fixture files and docs reports 0 exceptions | Automated scan in CI (G5) |
| NFR-28 | Privacy (retention; added P3) | Email outbox entries, which hold recipient addresses, are deleted 30 days after they are sent or finally fail (ASSUMPTION-33) | Integration test |
| NFR-29 | Privacy / content integrity (search indexing; added A1 fix round 1) | Until go-live is approved at A4, 100% of HTTP responses from the app (HTML pages, API responses, static files and error pages) carry the header `X-Robots-Tag: noindex`, and no `robots.txt` rule blocks those URLs (a crawler that may not fetch a page never sees its `noindex`). The header is on by default and switched off only by one configuration setting changed as part of the A4 go-live. Reason: the content is sample data (FR-07) and must not be indexed (`docs/design/stack-decision.md` §5). Source: Google Search Central, "Robots meta tag, data-nosnippet, and X-Robots-Tag specifications", https://developers.google.com/search/docs/crawling-indexing/robots-meta-tag (accessed 2026-12-21) | Automated header test (AC-09.7) on the schedule, a class details page, a legal page, an API endpoint, a static file and a 404 |
