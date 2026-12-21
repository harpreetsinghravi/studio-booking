# Studio Booking: project instructions

This app is built by the AI Software Factory, but it stands on its own: everything needed to work on it is in this repository.

- **Specification:** `docs/spec/` (idea, requirements, user stories with acceptance criteria, SRS). **Design:** `docs/design/` (stack decision, architecture, data model, API contract, UX).
- **Done means the gates pass:** `scripts/gate.sh slice` for a slice, `scripts/gate.sh pr` before merge (available after slice 0).
- **Factory state:** `.factory/state.yaml` (phase, slice), `.factory/reports/` (gate reports), `.factory/waivers.yaml`. Approvals in `.factory/approvals/` are created only by the human via `/factory-approve`. Never create or edit them.
- **Secrets:** never read or print `.env` files or keys; `.env.example` holds dummy values only.
- **Ask first** before production deploys, anything that costs money, creating external accounts/services/repos, destructive database operations and force pushes.

## Working on this app (stack pack: angular-spring-postgres)
- **Run everything:** `docker compose --profile full up -d --build --wait` → http://localhost:8080 (copy `.env.example` to `.env` first).
- **Develop:** `docker compose up -d db mailpit`, then `cd backend && ./mvnw spring-boot:run -Dspring-boot.run.profiles=local` and `cd frontend && npm start` (http://localhost:4200).
- **Done = gates pass:** `scripts/gate.sh slice` per change, `scripts/gate.sh pr` before merge. Reports in `.factory/reports/`.
- **API changes are contract-first:** edit `docs/design/api/openapi.yaml`, then `cd frontend && npm run api:generate`; the backend must match (ContractConformanceIT).
- **Database:** Flyway migrations in `backend/src/main/resources/db/migration`, `V<yyyyMMddHHmm>__<description>.sql`, forward-only.
- **Standards:** load the skills in `.claude/skills/` (angular-expertise, spring-expertise, api-standards, db-standards, testing-standards, security-checklist).
- **Tests link to acceptance criteria:** tag E2E tests `@AC-nn.m`; backend tests use `@DisplayName("AC-nn.m …")`.
