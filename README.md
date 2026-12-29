# Studio Booking

Let a small pottery studio's customers see upcoming classes and book or cancel a seat themselves, and let staff run classes, rosters and attendance without phone or email back-and-forth.

Angular 22 + Angular Material · Java 25 + Spring Boot 4.2 · PostgreSQL 18 · REST + OpenAPI. Built by the AI Software Factory from the `angular-spring-postgres` stack template.

| Path | What |
|---|---|
| `frontend/` | Angular SPA (signals, Signal Forms, generated API client, Sheriff module boundaries) |
| `backend/` | Spring Boot API (Spring Modulith modules, session + CSRF security, Flyway, Testcontainers) |
| `docs/design/api/openapi.yaml` | The API contract. The backend must match it (G5); the frontend client is generated from it |
| `docs/spec/` | Requirements, user stories, acceptance criteria, traceability matrix |
| `e2e/` | Playwright end-to-end and accessibility tests |
| `perf/` | k6 performance test and seed data |
| `scripts/gate.sh` | Quality gates G1–G10 |
| `.factory/` | Factory state, gate reports, waivers |

## Prerequisites

| Tool | Version | Check |
|---|---|---|
| Node.js | 24 LTS (`.nvmrc`; `nvm use`) | `node -v` |
| Java (Temurin) | 25 (`backend/.java-version`) | `java -version` |
| Docker | Docker Desktop or Engine with Compose v2 | `docker compose version` |

Maven is not needed: use the wrapper (`backend/mvnw`).

## Run locally

```bash
cp .env.example .env                      # local-only values; .env is git-ignored
```

**Everything in containers** (closest to production), at http://localhost:8080:

```bash
docker compose --profile full up -d --build --wait
```

**Day-to-day development** (hot reload):

```bash
docker compose up -d db mailpit           # PostgreSQL + Mailpit (the local mailbox, http://localhost:8025)
cd backend && ./mvnw spring-boot:run -Dspring-boot.run.profiles=local     # API on :8080, Swagger UI at /swagger-ui.html
cd frontend && npm ci && npm start        # SPA on http://localhost:4200, proxies /api to :8080
```

`./mvnw spring-boot:test-run` starts the API with a throwaway Testcontainers database instead (no compose needed).

**First admin.** There is no admin password in any file. The address needs a domain with a dot and only ASCII characters; otherwise nobody is invited and the API logs an error that doesn't name it. When no Active admin exists, the API invites `APP_ADMIN_EMAIL` at start-up and emails a set-password link (valid 72 hours) that you read in Mailpit at http://localhost:8025. Open it, choose a password, sign in at `/sign-in`. If the link expires, restart the API: it sends a new one. If the address was wrong, correct `APP_ADMIN_EMAIL` and restart: the link sent to the old address stops working, and the log names that account id (it stays listed as Invited).

**Forgotten password.** "Forgot password" (`POST /api/v1/auth/password-resets`) answers 202 for every address and emails a link, valid 60 minutes and usable once, only to an Active account. Setting a new password through it ends all of that account's sessions. At most 5 requests per address per hour send an email (the answer stays the same). An Active first admin who lost the password uses the same screen: restarting the API does not send a new invitation.

**Staff accounts.** An admin can change a member's role (it applies from their next request) and deactivate a member. Deactivation is permanent: it signs them out, erases the email address and password, ends their open links and keeps the name. The studio always keeps one Active admin. An invitation that expired before it was used (72 hours) is replaced by deactivating the account and inviting the same address again.

**Local sample staff** (only with the `local` profile, i.e. `./mvnw spring-boot:run -Dspring-boot.run.profiles=local`): Olu Adeyemi (`owner@example.com`, Admin) and Mira Chen (`mira@example.com`, Teacher), both with the dev-only password `terracotta glaze kiln 22`. Olu is Active, so no invitation is sent on a seeded database. Never loaded by the gate, the `full` profile or production. The same profile adds the five sample classes of `docs/content/studio-identity.md` (C-05), taught by Mira and Olu, dated a week or more after the database is first seeded (only when there is no class yet).

**Classes and the schedule.** Teachers and admins create classes (`POST /api/v1/staff/classes`); the start is typed in studio time (America/New_York), and a time skipped or repeated by a clock change is refused. Anyone can read the schedule of classes that have not started (`GET /api/v1/classes`, paged) and one class (`GET /api/v1/classes/{id}`). A staff member who teaches an upcoming class can't be deactivated.

**Email.** Every email goes to Mailpit (SMTP `mailpit:1025` inside compose); nothing leaves the machine. Mailpit's UI is bound to `127.0.0.1` and its store is a temporary file, pruned after 30 days or 500 messages (`MP_MAX_AGE`, `MP_MAX_MESSAGES`: the captured mail holds names and link tokens).

Stop with `docker compose --profile full down` (add `-v` to delete the local database).

## Configuration

All configuration is environment variables. Defaults suit local development; production values come from the platform's secret store, never from files in the repo.

| Variable | Used by | Purpose |
|---|---|---|
| `DB_URL` | api | JDBC URL, e.g. `jdbc:postgresql://db:5432/app` |
| `DB_USERNAME`, `DB_PASSWORD` | api, db | Database credentials |
| `DB_NAME` | db | Database name (compose) |
| `APP_ADMIN_EMAIL` | api | First admin (FR-73): invited by email link while no Active admin exists. There is no password variable |
| `APP_PUBLIC_BASE_URL` | api | Where emailed links point (token in the URL fragment), e.g. `http://localhost:8080` |
| `MAIL_HOST`, `MAIL_PORT`, `MAIL_USERNAME`, `MAIL_PASSWORD` | api | SMTP. Locally `mailpit` / `1025`, no credentials |
| `MAILPIT_PORT` | compose | Host port of the Mailpit UI (default 8025, bound to 127.0.0.1) |
| `APP_STUDIO_NAME`, `APP_STUDIO_ADDRESS`, `APP_STUDIO_PHONE`, `APP_STUDIO_EMAIL` | api | Studio identity for `GET /studio` and email footers (address lines separated by `;`). Fictional defaults |
| `APP_SEARCH_INDEXING` | api, web | `false` (default): every response, API and static, says `X-Robots-Tag: noindex` (NFR-29). `robots.txt` must not block anything, or the header is never read |
| `APP_LOGIN_IP_LIMIT` | api | Sign-in attempts per IP per 15 minutes (default 30, NFR-12). Raised only for gate and load-test stacks |
| `APP_CONFIRMATION_EMAIL_LIMIT` | api | Sign-up emails per address per hour (default 5, NFR-12). Raised only for gate stacks |
| `APP_JOBS_ENABLED` | api | `false` switches the in-process jobs off (email sender, closing of waitlists, the daily retention run, limiter clean-up). Default `true` |
| `SESSION_COOKIE_SECURE` | api | `true` (default) outside local http |
| `APP_PROBLEMS_BASE_URI` | api | Base URI of error `type` links in API problem responses |
| `SPRING_PROFILES_ACTIVE` | api | `local` for development; the image defaults to `prod` (JSON logs) |
| `WEB_PORT` | compose | Host port of the web container (default 8080) |

## Quality gates

A change is done only when the gates pass. CI runs the same script.

```bash
scripts/gate.sh slice      # G1–G5, fast security, E2E: before finishing a slice
scripts/gate.sh pr         # G1–G7: what CI requires to merge
scripts/gate.sh release    # G1–G8 + G10: release candidate
scripts/gate.sh lint unit  # any single gates: build lint unit integration contract security security-fast e2e a11y perf docs
```

CI runs the same script: `.github/workflows/ci.yml` (`gate.sh pr` on every pull request), `nightly.yml` (`gate.sh release` on all browsers), `build-images.yml` (scan, then push images to GHCR on main and tags). `deploy.yml` stays disabled until production deployment is approved (repository variable `DEPLOY_ENABLED`). Dependabot proposes weekly updates.

Each run writes `.factory/reports/gate-<name>-<time>.md` (result per check, trimmed failures). Full logs are in `.factory/logs/`.

| Gate | Checks |
|---|---|
| G1 Build | Maven package with `-Werror`; Angular production build with bundle budgets |
| G2 Lint | Spotless, Prettier, angular-eslint, Sheriff boundaries, frontend architecture rules |
| G3 Unit | JUnit + Mockito + ArchUnit + Modulith; Vitest. Coverage: frontend ≥70% overall and ≥80% stores; backend ≥80% services, ≥70% overall |
| G4 Integration | Spring Boot tests on PostgreSQL 18 (Testcontainers), authorization negatives |
| G5 Contract | Redocly lint, runtime API = contract (ContractConformanceIT), generated client up to date |
| G6 Security | gitleaks, npm audit, SpotBugs + FindSecBugs, Semgrep, Trivy (filesystem + images) |
| G7 E2E + a11y | Playwright flows, zero axe WCAG 2.2 A/AA violations, no console/CSP errors, Must ACs traced |
| G8 Performance | k6 at 50 VUs: read p95 < 500 ms, write p95 < 800 ms, errors < 1% |
| G10 Operability | README sections, stack starts healthy, smoke E2E |

Contract changes: edit `docs/design/api/openapi.yaml` first, then `cd frontend && npm run api:generate`, then implement the backend until G5 passes.

A failing check can be waived only with an entry in `.factory/waivers.yaml` (`id, gate, finding, reason, owner, expires`). Expired waivers fail every gate. Critical security findings cannot be waived.

## Operations

- **Health:** web `GET /healthz`; API liveness/readiness `/actuator/health/liveness` and `/readiness` (internal only, blocked at nginx). Every container has a healthcheck.
- **Logs:** the API logs JSON (ECS) in the `prod` profile. Each request carries an `X-Correlation-Id` (generated if absent) that appears in logs and in error responses. Framework loggers that write request values at DEBUG are pinned to INFO (`application.yaml`), and nginx's access log drops query strings.
- **Database migrations:** Flyway runs on API start-up (`backend/src/main/resources/db/migration`, `V<yyyyMMddHHmm>__<description>.sql`). Migrations are forward-only; never edit an applied migration.
- **Images:** CI builds and scans `api` and `web` images and pushes them to GHCR tagged with the commit SHA. `docker-compose.prod.yml` runs them by digest behind a TLS proxy.
- **Deploying** to production is a human-approved step (factory approval A4) after a backup is verified. There is no automatic production deploy.
- **Rate limits:** nginx allows sign-in 10/min per IP (burst 5) and the API 100/s per IP; excess requests get `429`. The API adds its own limits: 30 sign-in attempts per IP per 15 minutes. nginx overwrites `X-Forwarded-For` with the connecting address, so a client can't choose the address the limit keys on. ⚠️ On Docker Desktop for Mac every published-port client can reach nginx from one gateway address, so the per-IP limit acts as a shared limit locally. Behind the Caddy edge nginx takes the visitor's address from `X-Forwarded-For`, but only when the peer is Caddy's fixed address (`EDGE_PROXY_IP`, default `172.30.80.10`, in `EDGE_SUBNET` `172.30.80.0/24`, outside `EDGE_IP_RANGE` `172.30.80.128/25` from which Docker hands out the rest; change the three together if the subnet is taken). `docker-compose.prod.yml` then needs Docker Compose 2.23.1 or later. ⚠️ A CDN or another proxy in front of Caddy would make all visitors share one address again until Caddy and nginx are told to trust it.
- **Must do before go-live (DNS, A4):** give the domain an A record and **no AAAA record**. The edge publishes its ports on IPv4 only: IPv6 visitors would reach Caddy from one Docker address and share one sign-in limit.
- **Locked out?** Five failed sign-ins for one address in 15 minutes lock it for 15 minutes (known and unknown addresses alike), even with the right password. Setting a password through an emailed link (reset or staff set-password) ends the lock for that address; the per-IP limit stays. The limits live in API memory: restarting the API clears them.
- **"We’re busy just now" (503 `busy`)?** A request waited more than 3 s for a locked record. Nothing was saved; it can be sent again. A lasting run of these (`Gave up waiting for a locked record` in the API log) means a transaction is stuck in the database.
- **A reset email never came?** Requests are worked off in memory after the answer is sent: one made just before a restart is lost, so ask again. A full queue (500) is logged as `password-reset request dropped`.
- **Email:** emails are queued in the database (`email_outbox`) inside the business transaction and sent by a job every 15 s. A failed send is retried after 1 min, 5 min, 30 min, 2 h, 6 h and 15 h, then marked FAILED and logged by id (never the address). Sent and failed rows are removed after 30 days.
- **Sessions:** 60 minutes idle, 12 hours in total. Every request re-reads the account, so deactivation, a password reset or a role change takes effect on the next request. Sessions are in API memory: restarting the API signs everyone out.
- **Gate stack and the first admin:** `scripts/gate.sh` starts its own stack (own project, ports 18080 and 18025 for Mailpit), activates the first admin through the set-password email with `scripts/lib/bootstrap-admin.mjs`, and passes the random password to E2E and k6 in memory only. On a kept stack (`GATE_KEEP_STACK=1`), where the admin is already Active, the script replaces the password through a reset email; after 5 runs within an hour the limit stops the email (restart the `api` service).
