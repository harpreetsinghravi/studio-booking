# Stakeholders: Studio Booking

Pilot app (factory `docs/roadmap/pilot-plan.md`): the studio is fictional and the **factory owner plays both the owner and the client**. Each role is still recorded separately, so the approvals show which hat a decision was made in.

| Name | Organisation | Role (decision maker / user / approver / content owner) | Approves | Contact preference |
|---|---|---|---|---|
| Factory owner | AI Software Factory | Decision maker for the factory, approver, operator after A3 (updates, backups, any hosting) | A1, A2, A3, A4 (not in committed scope), change requests (factory side), X-cost / X-provision / X-db-destructive, `policy.yaml` | Claude Code main session; phone via the remote launcher; daily digest |
| Studio owner, played by the factory owner | Pottery studio (fictional, unnamed) | Client: decision maker for the business, content owner, staff user of the back office | A0 proposal acceptance, M2 design choice, demo feedback (M3, M4), change requests (client side), UAT sign-off, go-live (if ever) | Through the factory owner (same person) |
| Studio staff / teachers, played by the factory owner in UAT | Pottery studio (fictional) | User: staff role (create classes, roster, attendance) | None; UAT tester for staff scenarios | Through the factory owner |
| Customers: adult members of the public (test personas only) | n/a | User: public visitor and customer role; holders of privacy rights over their personal data | None; represented by UAT personas | n/a (no real customers in the pilot) |
| Factory agents (product-owner in shadow mode, spec-critic, design-critic, reviewers) | AI Software Factory | Advisers: predictions, verdicts and acceptance recommendations | None. Agents never approve or edit approval records | Files in the app repo (`docs/`, `.factory/`) |

## Approvals and who gives them
| Approval | What is approved | Given by | Recorded by |
|---|---|---|---|
| A0 | This proposal (scope, assumptions, estimate, $0 price, full delivery track) | Studio owner (client) | Factory owner, `/factory-approve studio-booking A0` |
| A1 | Requirements and stack/hosting | Factory owner, confirming with the studio owner (client) | Factory owner, `/factory-approve` |
| A2 | Design (architecture, contract, UX/visual design, plan) | Factory owner; the client chooses the visual direction at M2 | Factory owner, `/factory-approve` |
| CR-nn | Each change request after A0 | Studio owner (client) asks and accepts; factory owner approves | Factory owner, `/factory-approve studio-booking CR-nn` |
| UAT | UAT sign-off against the Must acceptance criteria | Studio owner (client) | Factory owner, `/factory-approve` |
| A3 | Release readiness (`release-audit.mjs` READY) | Factory owner | Factory owner, `/factory-approve` |
| A4 | Production deploy | Not in committed scope; needs a separate X-cost decision first | Factory owner |

The factory owner records client decisions (proposal acceptance, design choice, UAT sign-off, go-live) with `/factory-approve`, citing the client's written confirmation (email, signed document). In the pilot the client's written confirmation is the factory owner's own written statement, made explicitly in the client role (for example "As the studio owner, I accept the proposal"), quoted in the approval record ⚠️ (pilot convention; confirm it fits `/factory-approve` at A0).
