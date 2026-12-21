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
docker compose up -d db                   # PostgreSQL only
cd backend && ./mvnw spring-boot:run -Dspring-boot.run.profiles=local     # API on :8080, Swagger UI at /swagger-ui.html
cd frontend && npm ci && npm start        # SPA on http://localhost:4200, proxies /api to :8080
```

`./mvnw spring-boot:test-run` starts the API with a throwaway Testcontainers database instead (no compose needed).

Sign in with `APP_ADMIN_EMAIL` / `APP_ADMIN_INITIAL_PASSWORD` from `.env`. That account is created on the first start only, when the users table is empty.

Stop with `docker compose --profile full down` (add `-v` to delete the local database).

## Configuration

All configuration is environment variables. Defaults suit local development; production values come from the platform's secret store, never from files in the repo.

| Variable | Used by | Purpose |
|---|---|---|
| `DB_URL` | api | JDBC URL, e.g. `jdbc:postgresql://db:5432/app` |
| `DB_USERNAME`, `DB_PASSWORD` | api, db | Database credentials |
| `DB_NAME` | db | Database name (compose) |
| `APP_ADMIN_EMAIL`, `APP_ADMIN_INITIAL_PASSWORD` | api | First administrator, created only if there are no users. Change the password after first sign-in |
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
- **Logs:** the API logs JSON (ECS) in the `prod` profile. Each request carries an `X-Correlation-Id` (generated if absent) that appears in logs and in error responses.
- **Database migrations:** Flyway runs on API start-up (`backend/src/main/resources/db/migration`, `V<yyyyMMddHHmm>__<description>.sql`). Migrations are forward-only; never edit an applied migration.
- **Images:** CI builds and scans `api` and `web` images and pushes them to GHCR tagged with the commit SHA. `docker-compose.prod.yml` runs them by digest behind a TLS proxy.
- **Deploying** to production is a human-approved step (factory approval A4) after a backup is verified. There is no automatic production deploy.
- **Rate limits** (nginx): sign-in 10/min per IP (burst 5), API 100/s per IP. Excess requests get `429`.
- **Locked out?** Five failed sign-ins in 15 minutes lock an account for 15 minutes; it unlocks automatically.
