# Runbook: Studio Booking

Deploy preparation completes this file (backups, job health, security programme, breach procedure: NFR-07, NFR-26). What is here now is what increment 4a needs.

## The daily retention run (ADR-002)

The API runs it at 03:00 studio time, and about 10 s after a start if the latest 03:00 was not served. In this order: it removes the customers' links from classes 24 months old, clears out-of-date warnings, closes accounts whose warned deletion date has come, warns accounts unused for 23 months, deletes sign-ups unused for 7 days, and deletes finished emails and expired links after 30 days and closure records after 30 days.

**Health:** `select last_started_at, last_succeeded_at, last_failed_at, last_error from job_runs where job_name = 'daily-run'`. A `last_succeeded_at` older than 26 h is an incident. The log has one `daily-run done` line per run, with counts and times per step.

| In the log / `last_error` | Meaning | What to do |
|---|---|---|
| `daily-run step held step=X eligible=N limit=M` / `X:CeilingExceeded` | More than `M` were due in one run, so the step did **nothing**. The other steps ran | First check the server's clock (`date -u`) and that this is the right database (newest rows are recent). Only then raise the variable the line names (`APP_RETENTION_MAX_CLASSES` 200, `_CLOSURES` 25, `_WARNINGS` 100, `_UNCONFIRMED` 500) for one start, restart the API, and set it back. A flood of fake sign-ups can reach the last one |
| `daily-run unit failed step=X id=...` / `X:<error>` | That one record was left; the others were done | The next run tries it again (03:00 or a restart). The same id every day is a defect |
| `daily-run step failed step=X` | The whole step failed | Read the error type; restart once the cause is gone |
| `closure-log:IllegalStateException` | Closure records are not reaching the closure log | See the closure log table below |

**Stopping it** (for example while you look into a wrong clock): set `APP_JOBS_ENABLED=false` and restart. This also stops the email sender and the waitlist closing, so do it briefly.

**What the limits don't catch:** a wrong clock or an old database with fewer due records than the limits. There is no preview of what the next run would do.

**Before restarting on a restored database**, know that the run acts on what the dump says: a warned customer who signed in after the dump was taken looks inactive again. Restore with `APP_JOBS_ENABLED=false`, then run `update accounts set inactivity_warned_at = null, deletion_due_at = null where deletion_due_at is not null` (the next run warns again, with a new 30 days), and switch the jobs back on.

## After restoring a database dump: close the closed accounts again (ADR-006, NFR-17)

A dump taken before an account was closed brings that account back. The ids of closed accounts are kept outside the database, in `closures.jsonl` on the `closure-log` volume. The database backup never holds that volume; don't delete or restore it together with the database. The API creates the file at every normal start, so a missing file means a new or a wrong volume.

In the commands, `dc` stands for `docker compose -f docker-compose.prod.yml --env-file .deploy/prod.env`.

1. Stop the site: `dc stop web api`.
2. Note how many closures to expect. The file has one line each (a line can be there twice): `dc run --rm --no-deps --entrypoint wc api -l /var/lib/studio-booking/closure-log/closures.jsonl`. If an account was closed since the dump was taken, the answer is not 0.
3. Restore the dump (`pg_restore` into an empty database).
4. Start the API once with `APP_REPLAY_CLOSURES=true` (in the env file, or `APP_REPLAY_CLOSURES=true dc up -d api`). Before it serves anything it closes each logged account that the restored database still holds: future bookings are cancelled, waitlists are served as usual, and nothing goes to the person, not even an email the dump still held as waiting.
5. Read `dc logs api`. It must have `closure-replay done logged=N closed=M unreadable=0` and the API must be running. Compare `N` with step 2. `closed` is how many the dump had brought back; 0 is right if the dump is newer than every closure.
6. Set `APP_REPLAY_CLOSURES=false` again, then `dc up -d api web`.

Replaying twice changes nothing. If the flag is left on, every start replays again (and a damaged file then stops that start too).

### When the start is refused or the log complains

While a start is refused, `restart: unless-stopped` keeps trying: run `dc stop api` before you repair anything.

| In the log | Meaning | What to do |
|---|---|---|
| `there is no closure log at ...` (the API doesn't start) | New, lost or wrong volume | Find the right volume (`docker volume ls`; its name starts with the compose project name) and start again. Don't create the file by hand to get past this |
| `closure-log unreadable line=N` and `line(s) of the closure log could not be read` (doesn't start) | The other lines **were applied**; line `N` was not | Edit the file: `dc run --rm --no-deps --entrypoint vi api /var/lib/studio-booking/closure-log/closures.jsonl`. A line cut short by a crash has usually been written again in full further down (look for the start of its id): then remove the cut line. If it hasn't, complete it from the security log (`event=account-closed account=...` and its time). Start again |
| `the closure log is EMPTY` (serves) | Nothing was closed again | Right only if no account was closed since the dump was taken. Otherwise `dc stop web api` and find the right volume |
| `closure-log lacks closures the database records count=K` (serves) | The database knows of closures that the file does not hold | Wrong volume, an older copy of the file, or a damaged line. Stop and find out before you go on |
| `closure-log created, empty` (serves) | The file was not there at a normal start | Right on a new installation only |
| `closure-log not checked error=...` (serves) | The database didn't answer the check at start-up; whether the file is complete isn't known | Restart the API once the database is well and read the log again |
| `closure-log not usable error=...` (serves) | The file can't be opened for writing and reading; new closures are not reaching it | Fix the volume or its owner (uid 10001), then restart. The missed closures are appended then |
| `AccessDeniedException` with `Failed to start bean 'closureStartup'` (doesn't start) | Replay can't read the file | Fix its permissions (owner uid 10001) and start again |

### A copy off the host (needed before the site opens to customers: OI-Q11)

`backup.sh` holds the database only. Until this is automated there is **no** copy: losing the host loses the closure log and the security log together.

- Copy `closures.jsonl` off the host at least as often as the dump, beside the dump and never inside it; keep each copy 30 days.
- After losing a host, put the newest copy on the volume **before** the API starts for the first time: a normal start creates an empty file, and a replay with that file serves with only the error `EMPTY`.
- Closures made after the newest copy can't be named. The site stays shut until the owner has decided.

If the log is lost for good, the accounts closed since the dump can't be named from it. Don't open the site: the security log (`event=account-closed`) may still list the ids; otherwise it is the owner's decision (breach procedure).

If the log has `closure-log append failed`, the account is closed but its id isn't in the file yet. The API appends it at its next start and with the next closure. Check that the volume is mounted and has space.
