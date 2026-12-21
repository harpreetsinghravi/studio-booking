# Studio Booking: project instructions

This app is built by the AI Software Factory, but it stands on its own: everything needed to work on it is in this repository.

- **Specification:** `docs/spec/` (idea, requirements, user stories with acceptance criteria, SRS). **Design:** `docs/design/` (stack decision, architecture, data model, API contract, UX).
- **Done means the gates pass:** `scripts/gate.sh slice` for a slice, `scripts/gate.sh pr` before merge (available after slice 0).
- **Factory state:** `.factory/state.yaml` (phase, slice), `.factory/reports/` (gate reports), `.factory/waivers.yaml`. Approvals in `.factory/approvals/` are created only by the human via `/factory-approve`. Never create or edit them.
- **Secrets:** never read or print `.env` files or keys; `.env.example` holds dummy values only.
- **Ask first** before production deploys, anything that costs money, creating external accounts/services/repos, destructive database operations and force pushes.
