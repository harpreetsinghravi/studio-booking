# Runbook: Studio Booking

Deploy preparation completes this file (backups, job health, security programme, breach procedure: NFR-07, NFR-26). What is here now is what increment 4a needs.

## After restoring a database dump: close the closed accounts again (ADR-006, NFR-17)

A dump taken before an account was closed brings that account back. The ids of closed accounts are kept outside the database, in `closures.jsonl` on the `closure-log` volume. The database backup never holds that volume; don't delete or restore it together with the database.

1. Stop the site: `docker compose -f docker-compose.prod.yml --env-file .deploy/prod.env stop web api`.
2. Restore the dump (`pg_restore` into an empty database).
3. Start the API once with `APP_REPLAY_CLOSURES=true` (in the env file, or `APP_REPLAY_CLOSURES=true docker compose ... up -d api`). Before it serves anything it closes each logged account that the restored database still holds: future bookings are cancelled, waitlists are served as usual, and no email goes to the person.
4. Check the log for `closure-replay done logged=N closed=M`. Any `closure-log unreadable line=N` means that line of the file was not applied: look at it, repair it and start once more. If the start fails, don't open the site.
5. Set `APP_REPLAY_CLOSURES=false` again, then start `api` and `web`.

Replaying twice changes nothing.

If the log has `closure-log append failed`, the account is closed but its id isn't in the file yet. The API appends it at its next start and with the next closure. Check that the volume is mounted and has space.
