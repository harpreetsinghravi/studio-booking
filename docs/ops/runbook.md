# Runbook: Studio Booking

Deploy preparation completes this file (backups, job health, security programme, breach procedure: NFR-07, NFR-26). What is here now is what increment 4a needs.

## The daily retention run (ADR-002)

The API runs it at 03:00 studio time, and about 10 s after a start if the latest 03:00 was not served. In this order: it removes the customers' links from classes 24 months old, clears out-of-date warnings, closes accounts whose warned deletion date has come, warns accounts unused for 23 months, deletes sign-ups unused for 7 days, and deletes finished emails and expired links after 30 days and closure records after 30 days.

In the commands, `dc` stands for `docker compose -f docker-compose.prod.yml --env-file .deploy/prod.env --env-file .deploy/current.env`. `prod.env` holds the settings, `current.env` the image names of the version that runs (`scripts/deploy.sh` writes it). Both files, in this order. Add `-p <name>` if you deployed with `DEPLOY_PROJECT`.

Run the commands in the app's folder on the machine that ran `scripts/deploy.sh`; for a remote host, `export DOCKER_HOST=ssh://user@host` first. The GitHub deploy workflow runs on a machine that is thrown away, so its `current.env` is gone: with `prod.env` in place, write it from what runs:

```sh
printf 'API_IMAGE=%s\nWEB_IMAGE=%s\n' "$(docker inspect -f '{{.Config.Image}}' studio-booking-api-1)" "$(docker inspect -f '{{.Config.Image}}' studio-booking-web-1)" > .deploy/current.env
```

A changed setting reaches the API only with `dc up -d api`, which makes the container again. `dc restart api` keeps the old values.

**Health.** Run this daily; `incident` = `t` needs a person. Nothing sends it to you yet (deploy preparation).

```sql
select last_succeeded_at, last_succeeded_due_at, last_failed_at, last_error,
       last_succeeded_at is null
           or last_succeeded_at < now() - interval '26 hours'
           or last_succeeded_at > now() + interval '5 minutes'
           or coalesce(last_succeeded_due_at > now() + interval '5 minutes', false)
           or coalesce(last_failed_at > now() + interval '5 minutes', false)
           or coalesce(last_failed_at > last_succeeded_at, false) as incident
from job_runs where job_name = 'daily-run';
```

Save the query as `health.sql` and run it with `dc exec -T db sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB"' < health.sql`. A time in the future is an incident: the clock was or is wrong. The log has one `daily-run done` line per run, with counts and times per step.

| In the log / `last_error` | Meaning | What to do |
|---|---|---|
| `daily-run step over limit step=close` or `warn` / `X:Backlog` | More were due than one run takes. It did the limit, those waiting longest first; `left=N` follow, the limit per day. Said again every day until none are left | Expected after a launch or an import, or after some days down. Check that `left` shrinks. If it is not expected, check the clock and the database, and stop the jobs (below) before 03:00 |
| `daily-run step held step=anonymise` or `unconfirmed` / `X:CeilingExceeded` | More than the limit were due, so the step did **nothing**, and will do nothing until you act. The other steps ran | First check the server's clock (`date -u`) and that this is the right database (newest rows are recent). Only then raise the variable the line names (`APP_RETENTION_MAX_CLASSES` 200, `APP_RETENTION_MAX_UNCONFIRMED` 500) in the env file and `dc up -d api`. The step runs at that start, or at the next 03:00 if the same run also had a backlog. Once it has run, set the number back and `dc up -d api` again. A flood of fake sign-ups can reach the second |
| `daily-run clock fault storedSlot=...` / `clock:StoredSlotInTheFuture` | The last run was stored with a time that has not come yet: the clock was ahead then, or is behind now. This run removed, deleted and sent nothing; it took back warnings dated in the future. **The next 03:00 runs everything** | Before that 03:00: check the clock. If it is wrong, or the ahead run may have closed or anonymised too much (`daily-run done` lines and the security log say what), stop the jobs |
| `daily-run unit failed step=X id=...` / `X:<error>` | That one record was left; the others were done | The next run tries it again (03:00, or a start if that run had no backlog). The same id every day is a defect |
| `daily-run step failed step=X` | The whole step failed | Read the error type; `dc up -d --force-recreate api` once the cause is gone |
| `closure-log not pruned` | A step is held or has a backlog, or the clock was wrong: no closure record is dropped meanwhile | Nothing; it follows once the cause is gone |
| `closure-log:IllegalStateException` | Closure records are not reaching the closure log | See the closure log table below |
| `APP_RETENTION_MAX_CLOSURES (...) must be at least 4 times` or `must be 1 or more` (the API doesn't start) | The limits would stop a step for good | Correct the env file, `dc up -d api` |

**Stopping it** (for example while you look into a wrong clock). This also stops the email sender and the waitlist closing, so do it briefly. Don't deploy while it is stopped: a deploy from GitHub writes `prod.env` anew from its secret and switches the jobs back on.

```sh
printf '\nAPP_JOBS_ENABLED=false\n' >> .deploy/prod.env
dc up -d --wait api
dc logs api | grep 'jobs enabled' | tail -n 1     # jobs enabled=false
```

To switch it back on:

```sh
sed -i.bak '/^APP_JOBS_ENABLED=false$/d' .deploy/prod.env && rm .deploy/prod.env.bak
dc up -d --wait api
dc logs api | grep 'jobs enabled' | tail -n 1     # jobs enabled=true
```

**What the guards don't catch:** a clock that is ahead while a run works. That run warns up to `APP_RETENTION_MAX_WARNINGS` people who are not due, closes up to `APP_RETENTION_MAX_CLOSURES` people whose 30 days are not really over (each was warned before, and has 23 months without activity by that clock), and anonymises and deletes up to the other two limits. There is no preview of what the next run would do.

## After restoring a database dump: close the closed accounts again (ADR-006, NFR-17)

A dump taken before an account was closed brings that account back. The ids of closed accounts are kept outside the database, in `closures.jsonl` on the `closure-log` volume. The database backup never holds that volume; don't delete or restore it together with the database. The API creates the file at every normal start, so a missing file means a new or a wrong volume.

Do this after **every** restore, also when no account was closed since the dump: step 4 also takes back every pending inactivity warning, because the dump doesn't know who has signed in since it was taken.

1. Stop the site and set the two restore settings. They stay in the env file until step 6, so that every start in between, after a repair too, applies the closures and runs no jobs. Don't deploy during a restore.

   ```sh
   dc stop web api
   printf '\nAPP_REPLAY_CLOSURES=true\nAPP_JOBS_ENABLED=false\n' >> .deploy/prod.env
   dc up -d --wait db
   ```

2. Note how many closures to expect. The file has one line each (a line can be there twice): `dc run --rm --no-deps --entrypoint wc api -l /var/lib/studio-booking/closure-log/closures.jsonl`. If an account was closed since the dump was taken, the answer is not 0.
3. Restore the dump into an empty database. **This drops the present database**: keep a copy of it first (`BACKUP_DIR=before-restore scripts/backup.sh`, delete it within 30 days) and check the name of the dump.

   ```sh
   dc exec -T db sh -c 'dropdb -U "$POSTGRES_USER" --force "$POSTGRES_DB" && createdb -U "$POSTGRES_USER" "$POSTGRES_DB"'
   dc exec -T db sh -c 'pg_restore -U "$POSTGRES_USER" -d "$POSTGRES_DB" --no-owner --exit-on-error' < backups/db-<time>.dump
   ```

4. Start the API: `dc up -d --force-recreate --wait --wait-timeout 180 api`. Before it serves anything it takes back the pending warnings and drops their waiting emails, then closes each logged account that the restored database still holds: future bookings are cancelled, waitlists are served as usual, and nothing goes to the person, not even an email the dump still held as waiting.
5. Read `dc logs api`. It must have `jobs enabled=false`, `closure-replay warnings cleared=K`, `closure-replay done logged=N closed=M unreadable=0`, and `Started Application`. Compare `N` with step 2. `closed` is how many the dump had brought back; 0 is right if the dump is newer than every closure, or if a refused start before this one had already applied them. **If the start is refused or anything is missing:** `dc stop api`, repair it (table below), **repeat step 4, then step 5.** Don't go on to step 6.
6. Take the two settings out again and start the site:

   ```sh
   sed -i.bak -E '/^APP_(REPLAY_CLOSURES=true|JOBS_ENABLED=false)$/d' .deploy/prod.env && rm .deploy/prod.env.bak
   dc up -d --wait api web
   ```

7. Read `dc logs api` again: `jobs enabled=true`, no `closure-replay` line, and within a minute a `daily-run done` line if the dump's last run is older than the latest 03:00. That run warns those unused for 23 months anew, with 30 new days. Emails that were waiting in the dump are sent now, even if they were sent before the failure.

Replaying twice changes nothing. If the flag is left on, every start replays again and takes back every warning again, so that nobody unused is ever deleted and they are warned after each start (and a damaged file then stops that start too).

### When the start is refused or the log complains

While a start is refused, `restart: unless-stopped` keeps trying: run `dc stop api` before you repair anything.

| In the log | Meaning | What to do |
|---|---|---|
| `there is no closure log at ...` (the API doesn't start) | New, lost or wrong volume | Find the right volume (`docker volume ls`; its name starts with the compose project name) then repeat step 4, then step 5. Don't create the file by hand to get past this |
| `closure-log unreadable line=N` and `line(s) of the closure log could not be read` (doesn't start) | The other lines **were applied**; line `N` was not | Edit the file: `dc run --rm --no-deps --entrypoint vi api /var/lib/studio-booking/closure-log/closures.jsonl`. A line cut short by a crash has usually been written again in full further down (look for the start of its id): then remove the cut line. If it hasn't, complete it from the security log (`event=account-closed account=...` and its time). Then repeat step 4, then step 5 |
| `the closure log is EMPTY` (serves) | Nothing was closed again | Right only if no account was closed since the dump was taken. Otherwise `dc stop web api`, find the right volume, and repeat step 4, then step 5 |
| `closure-log lacks closures the database records count=K` (serves) | The database knows of closures that the file does not hold | Wrong volume, an older copy of the file, or a damaged line. `dc stop api` and find out before you go on; once it is mended, repeat step 4, then step 5 (outside a restore: `dc up -d --force-recreate api`) |
| `closure-log created, empty` (serves) | The file was not there at a normal start | Right on a new installation only |
| `closure-log not checked error=...` (serves) | The database didn't answer the check at start-up; whether the file is complete isn't known | `dc up -d --force-recreate api` once the database is well, and read the log again |
| `closure-log not usable error=...` (serves) | The file can't be opened for writing and reading; new closures are not reaching it | Fix the volume or its owner (uid 10001), then `dc up -d --force-recreate api`. The missed closures are appended then |
| `AccessDeniedException` with `Failed to start bean 'closureStartup'` (doesn't start) | Replay can't read the file | Fix its permissions (owner uid 10001), then repeat step 4, then step 5 |

### A copy off the host (needed before the site opens to customers: OI-Q11)

`backup.sh` holds the database only. Until this is automated there is **no** copy: losing the host loses the closure log and the security log together.

- Copy `closures.jsonl` off the host at least as often as the dump, beside the dump and never inside it; keep each copy 30 days.
- After losing a host, put the newest copy on the volume **before** the API starts for the first time: a normal start creates an empty file, and a replay with that file serves with only the error `EMPTY`.
- Closures made after the newest copy can't be named. The site stays shut until the owner has decided.

If the log is lost for good, the accounts closed since the dump can't be named from it. Don't open the site: the security log (`event=account-closed`) may still list the ids; otherwise it is the owner's decision (breach procedure).

If the log has `closure-log append failed`, the account is closed but its id isn't in the file yet. The API appends it at its next start and with the next closure. Check that the volume is mounted and has space.
