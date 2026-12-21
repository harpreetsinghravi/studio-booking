# SCR-15 Staff accounts
**Pattern:** List + form dialog. **Route:** `/office/staff`. **Roles:** admin only (teacher: 403, AC-03.6, and the nav item is hidden). **Stories:** US-03 (AC-03.1, 03.4, 03.5, 03.7), US-04 (AC-04.1, 04.3..04.5), US-05 (AC-05.1..05.3), US-01. Shell: G2.

## Wireframe
```
Staff accounts                                        [ Invite a staff member ]
Name           Email              Role      Status         
Olu Adeyemi    owner@example.com  Admin     • Active (you)   Change role
Mira Chen      mira@example.com   Teacher   • Active         Change role | Deactivate
Jo Park        jo@example.com     Teacher   ● Invited (link expires Wed 6 Jan, 9:00 AM EST)  Send a new link | Deactivate
Sam Cole       —                  Teacher   × Deactivated
```
## Components
`app-page-header`, `app-data-table` (staff only: never customers, FR-90), `app-status-chip`, row menu, three dialogs (`mat-dialog`): Invite, Change role, `app-confirm-dialog` for Deactivate. Handset: card list.
## Dialogs and fields
**Invite a staff member:** Name* ("Enter a name"), Email* (`type="email"`: "Enter an email address like name@example.com"; in use: "This email address is already in use" (AC-03.4)), Role* (radio: Teacher, Admin, default Teacher; help "Admins can also manage staff accounts."). Primary **Send invitation**. Success: "Invitation sent to mira@example.com. The link works for 72 hours." Errors inline with summary (AC-03.5).
**Change role:** radio Teacher/Admin; primary **Save role**; refused (own last admin, AC-05.2): "You're the only admin. Make someone else an admin first." Teacher cannot (AC-05.3).
**Deactivate:** `app-confirm-dialog` "Deactivate Mira Chen? She will be signed out and can't sign in again. Her email address and password are erased. Her name stays on past classes. This can't be undone." [Keep account] (default) [Deactivate Mira Chen]. Refusals shown in the dialog as an error note, account unchanged: teaches upcoming classes "Mira teaches 1 upcoming class. Reassign or cancel it first." (AC-04.3, with a link to those classes); self or last admin (AC-04.4): "You can't deactivate yourself while you're the only admin."
## Actions
| Label | Role | Result |
|---|---|---|
| Invite a staff member (primary) | admin | dialog |
| Change role, Send a new link, Deactivate | admin | per dialogs; own row: Deactivate absent, with text "(you)" |
## States
- **Loading:** 3 skeleton rows.
- **Empty (AC-03.7):** only the signed-in admin exists, so the table has one row; below it: "You're the only staff member. Invite a teacher so they can run their own classes." [Invite a staff member].
- **Error:** "We couldn't load staff accounts. Try again."
- **Populated:** as wireframe.
## A11y
Status text + glyph; row action names include the person; dialog focus per G7; after deactivation the row stays with "Deactivated" and focus returns to the table caption; changes announced.
## Open issues
OI-10: "Send a new link" is not in a story but is needed for Invited and expired invitations (AC-01.3 flow for non-first admins). Proposed; confirm with the spec owner.
