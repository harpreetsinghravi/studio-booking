# SCR-15 Staff accounts
**Pattern:** List + form dialog. **Route:** `/office/staff`. **Roles:** admin only (teacher: 403, AC-03.6, and the nav item is hidden). **Stories:** US-03 (AC-03.1, 03.4, 03.5, 03.7), US-04 (AC-04.1, 04.3..04.5), US-05 (AC-05.1..05.3), US-01. Shell: G2.

## Wireframe
```
Staff accounts                                        [ Invite a staff member ]
Name           Email              Role      Status         
Olu Adeyemi    owner@example.com  Admin     • Active (you)   Change role
Mira Chen      mira@example.com   Teacher   • Active         Change role | Deactivate
Jo Park        jo@example.com     Teacher   ● Invited        Deactivate
                                            Link expired? Deactivate this account and invite them again.
Sam Cole       —                  Teacher   × Deactivated
```
## Components
`app-page-header`, `app-data-table` (staff only: never customers, FR-90), `app-status-chip`, row menu, three dialogs (`mat-dialog`): Invite, Change role, `app-confirm-dialog` for Deactivate. Handset: card list.
## Dialogs and fields
**Invite a staff member:** Name* ("Enter a name"), Email* (text with `inputmode="email"`, as built: "Enter an email address like name@example.com"; in use: "This email address is already in use" (AC-03.4)), Role* (radio: Teacher, Admin, default Teacher; help "Admins can also manage staff accounts."). Primary **Send invitation**. Success: "Invitation sent to mira@example.com. The link works for 72 hours." Errors inline with summary (AC-03.5).
**Change role** (active people only; the server refuses it for others): radio Teacher/Admin with a line under it: "Current role: {role}. Admins can also manage staff accounts."; when Admin is chosen, "{name} will be able to manage staff accounts the next time they open a page."; when Teacher is chosen, "{name} will no longer be able to manage staff accounts." (for yourself: "You will no longer be able to manage staff accounts, and you will leave this page."). Primary **Save role**; refused with the reason and "Close" only (own last admin, AC-05.2): "You're the only admin. Make someone else an admin first." Teacher cannot (AC-05.3).
**Deactivate:** `app-confirm-dialog` "Deactivate Mira Chen? Mira Chen will be signed out and can't sign in again. Their email address and password are erased. Their name stays on past classes. This can't be undone." For an invited person: "Jo Park's invitation stops working: they can't set a password or sign in. Their email address is erased. This can't be undone." [Keep account] (default) [Deactivate Mira Chen]. Refusals shown in the dialog as an error note, account unchanged: teaches upcoming classes "Mira Chen teaches 1 upcoming class. Reassign or cancel it first." (AC-04.3; with the link "See classes" to `/office/classes?teacher={id}` (from increment 1b; opens on that teacher from 2c), and "Close" as the only button, because trying again can't help); self or last admin (AC-04.4): "You can't deactivate yourself while you're the only admin."
## Actions
| Label | Role | Result |
|---|---|---|
| Invite a staff member (primary) | admin | dialog |
| Change role (active people), Deactivate (active and invited people) | admin | per dialogs; own row: Deactivate absent, with text "(you)" |
## States
- **Loading:** 3 skeleton rows.
- **Empty (AC-03.7):** only the signed-in admin exists, so the table has one row; below it: "You're the only staff member. Invite a teacher so they can run their own classes." [Invite a staff member].
- **Error:** "We couldn't load staff accounts. Try again."
- **Populated:** as wireframe. While the whole list fits on one page (50 people), deactivated people come last and are counted apart ("5 people, 1 deactivated"); with more, the server's order and total are shown.
- **Answer lost** (no answer or a server error after an action): the page reads the account or list again and reports what it finds. If it can't tell: "We couldn't confirm whether {name} was deactivated. Check the list before you try again."; "We couldn't confirm whether {name} is now {an admin or a teacher}. Check the role before you try again."; "We couldn't confirm whether the invitation to {email} was sent. Check the list before you try again." An invitation found this way: "{email} already has an invitation. If the email doesn't arrive, deactivate the account and invite them again."
## A11y
Status text + glyph; row action names include the person; dialog focus per G7; after deactivation the row stays with "Deactivated" and focus returns to the table caption; changes announced.
## Open issues
OI-10, settled: no "Send a new link" in this release (dev-plan §11, C-3). An expired invitation is deactivated and sent again.
