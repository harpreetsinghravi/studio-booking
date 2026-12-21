# Proposal: Studio Booking for a small pottery studio (fictional pilot client)

Prepared by the factory (owner: the AI Software Factory, run by the factory owner) · 2026-12-21 · Valid until 2027-03-31 (end of the pilot's pre-authorisations in the factory `policy.yaml`). Structure follows statement-of-work practice (e.g., the NIH NITAAC software SOW sample): objectives, scope, deliverables, schedule, acceptance, change control, payment.

> **Pilot note.** This is the factory's pilot app (factory `docs/roadmap/pilot-plan.md`). The studio is fictional and the factory owner plays the client. Price is $0, there is no deadline, and the committed scope ends at A3 (release readiness) plus a deploy-prep rehearsal on the owner's Mac. Going online is a separate, later cost decision.

## 1. Objectives
The studio wants its adult customers to find upcoming classes, book or cancel a seat and join a waitlist themselves, and wants its staff to run classes, rosters and attendance without phone or email back-and-forth.

**Success is measured by:**
1. Customers book and cancel without contacting the studio (every booking and cancellation in UAT is completed by the customer persona alone).
2. No class is ever overbooked, including when two people take the last seat at the same moment (proved by an automated concurrency test).
3. A seat freed by a cancellation goes to the first person on the waitlist automatically, with no staff action.
4. Pilot measure: the app reaches A3 with `release-audit.mjs` READY and every slice's review loop closed.

## 2. Scope
**In scope** (features as outcomes, from the idea and the idea brief):
1. **Public class schedule:** anyone, without signing in, sees upcoming classes with date, time, teacher and seats left.
2. **Customer accounts:** a customer creates an account and signs in and out.
3. **Booking:** a signed-in customer books a seat, sees their own bookings, and cancels up to 24 hours before the class starts. A customer can never see or change another customer's bookings.
4. **No overbooking:** seats are allocated so that a class never exceeds its capacity, even under simultaneous bookings.
5. **Waitlist:** when a class is full, a customer joins its waitlist. When a booked customer cancels, the first person on the waitlist gets the seat automatically.
6. **Staff back office:** staff sign in, create classes (date, time, teacher, capacity), see who is booked and mark attendance. Staff accounts are managed in the app.
7. **Privacy and accessibility:** the obligations that customer accounts create under the factory's legal pack for the US (incl. CA, NY, MI, IN, UT, NJ), the EU and the UK (e.g., privacy notice, rights requests, retention, exact list set in discovery ⚠️), and WCAG 2.2 AA on every screen.
8. **Distinctive visual design** for the public pages (ADR-013: custom, not templated).
9. **Deploy-prep rehearsal on the owner's Mac:** production-style compose file, restore drill and rollback drill.

Detailed business rules, notifications and data retention are settled in discovery (P1) and approved at A1. Anything there that changes this estimate materially is raised before A1, not absorbed.

**Out of scope:**
- Online payments of any kind (payment happens at the studio).
- Children's classes and any children's data.
- Gift cards, memberships, class passes or packages.
- Native mobile apps (the site works on mobile browsers).
- Production hosting, a domain and go-live (milestone M6 / approval A4). Possible later as a separate cost decision (§5).
- Any paid third-party service or new external account other than the pre-authorised public GitHub repository.
- Multiple studio locations, reporting dashboards beyond the roster and attendance, marketing features (newsletters, discounts).
- Migration of existing customer data (the studio is fictional; there is none).

**Assumptions** (what the estimate relies on):
| ID | Assumption | Status |
|---|---|---|
| PA-01 | **Budget (Q-01):** $0/month during the pilot: the app runs only on the owner's Mac until A3. If it is put online later, up to about $10/month for one small VPS running Docker Compose, approved separately as X-cost. | Confirmed by the owner 2026-12-21 (Q-01–Q-03) |
| PA-02 | **Operations (Q-02):** the studio owner (played by the factory owner) is not technical and uses the staff screens only; the factory owner handles updates, backups and any hosting. | Confirmed by the owner 2026-12-21 (Q-01–Q-03) |
| PA-03 | **Volumes (Q-03):** about 1,000 visitors/month, 2 staff, up to 300 customer accounts, about 15 classes/week of 6–12 seats, about 600 bookings/month. | Confirmed by the owner 2026-12-21 (Q-01–Q-03) |
| PA-04 | Factory coverage is `COVERED: public-web-app` with the supported pack `angular-spring-postgres`; no pack-track work is needed. The stack and hosting are confirmed at P3b and approved at A1, including how the public schedule's search visibility is handled. | From the idea brief (coverage checked 2026-12-21) |
| PA-05 | All content is fictional: the factory writes the studio copy and sample classes, clearly marked as sample data. No photos are supplied; the design must not depend on client photography. | Pilot convention |
| PA-06 | Only test data is used; no real customer data enters the app or the repository. | Pilot convention |
| PA-07 | The source repository is the **public** GitHub repository `studio-booking` under the owner's account, pre-authorised in the factory `policy.yaml` (2026-12-21; this supersedes "private" in pilot-plan §2). | Owner policy |
| PA-08 | The owner answers questions and approvals as they arrive. There is no deadline, so delays extend calendar time but not effort. | Pilot convention |
| PA-09 | "UAT on staging" means a production-like local environment on the owner's Mac, since no hosted staging exists in the committed scope ⚠️. | To confirm at the UAT plan |
| PA-10 | Owner time for answers, approvals, demos and UAT is roughly 6–10 hours over the pilot ⚠️ (estimate, not measured). | Estimate |

## 3. Deliverables
- The custom web app (public schedule, customer booking and waitlist, staff back office) as source code in the public GitHub repository `studio-booking`, with CI on GitHub Actions.
- Design: visual directions, then the approved design (M2).
- Specification and traceability: requirements, user stories with acceptance criteria, SRS, design and API contract.
- Tests: unit, integration, contract, end-to-end, accessibility and the concurrency test for seat allocation.
- Documentation: README, runbook, deployment guide, a user guide for the staff screens, CHANGELOG.
- Deploy-prep rehearsal on the owner's Mac: production compose file, restore drill, rollback drill.
- Pilot by-products for the factory: usage and metrics per phase and slice, the factory defect log entries, and the app retro.

Not delivered in the committed scope: deployment to hosting and a training session on a live site (no live site exists). A staff walkthrough is part of UAT.

## 4. Approach and milestones
| Milestone | What the client sees | Client action |
|---|---|---|
| M1 Requirements + stack/hosting | Requirements summary, stack and hosting plan, monthly cost if later put online | Approve (A1) |
| M2 Design | 2–3 visual directions, then the chosen design | Choose / approve (A2) |
| M3 Walking skeleton demo | Staff create a class; the public schedule shows it with seats left | Feedback |
| M4 Feature-complete demo | Booking, cancellation, waitlist, roster and attendance | Feedback |
| M5 UAT | Test plan and the production-like local environment (PA-09) | Test and sign off (UAT) |
| M6 Launch | Not in committed scope: replaced by A3 release readiness plus the local deploy-prep rehearsal | Approve A3 |

Expected build order (the architect fixes the real plan at P7): slice 0 foundation (pack #1 with sign-in and staff account management, CI) → slice 1 walking skeleton (staff create classes, public schedule) → slice 2 booking (sign-up, book, my bookings, cancel, no overbooking) → slice 3 waitlist and attendance.

## 4a. Delivery track
**Delivery track:** full

Light = same quality gates, approvals and independent reviews, with less ceremony (A1 asked together with A2, demos and reports at milestones only). Full rules: factory `docs/architecture/delivery-tracks.md`.

| # | Eligibility question | Yes/No | Why |
|---|---|---|---|
| L1 | Brochure, portfolio, content/blog or catalogue **without checkout** | No | Archetype is `public-web-app` with bookings and a staff back office |
| L2 | No end-user accounts or sign-in | No | Customers create accounts and sign in |
| L3 | No payments, orders, bookings or stored transactions | No | Bookings, cancellations and waitlist entries are stored transactions |
| L4 | Personal data only from contact/enquiry/newsletter forms | No | Customer profiles (name, email) with booking and attendance history |
| L5 | No integration writing to third-party systems beyond email, CMS, analytics, maps | Yes | No third-party integrations in scope (any notification service is settled in discovery) |
| L6 | No sector regulation (health, finance, education records) | Yes | Adult leisure classes at a private studio; attendance is not a regulated education record ⚠️ (to confirm in the legal pack) |
| L7 | ≤ 6 slices after slice 0 | Yes | 3 slices after slice 0 |

Four "no" answers, so the full track applies (the highest-risk answer decides).

## 5. Estimate
Three-point estimate per work package (optimistic / most likely / pessimistic; expected = (O + 4M + P) / 6, σ ≈ (P − O) / 6), with a range, not a single number.

**Unit: factory sessions.** One factory session is one orchestrator working session with its subagents, from a fresh context to a checkpoint (the unit of the factory's slice cycle-time metric). Reference point: pack #1 took about two working sessions. Token usage per phase and slice is measured by `usage.mjs` as the pilot runs.

**Uncalibrated.** The factory has no finished apps yet (`registry/metrics.yaml` is empty), so no reference-class correction is possible. This pilot is the first data point for the pricing worksheet.

| Work package | O | M | P | Expected | σ |
|---|---|---|---|---|---|
| WP1 Discovery, requirements and SRS (P1–P3, spec-critic rounds, legal obligations) | 1 | 1.5 | 3 | 1.67 | 0.33 |
| WP2 Stack and hosting selection (P3b) and A1 | 0.25 | 0.5 | 1 | 0.54 | 0.13 |
| WP3 Design: architecture, data model, API contract, UX and visual directions, development plan, design-critic rounds (P4–P7) | 1 | 2 | 4 | 2.17 | 0.50 |
| WP4 Slice 0 foundation: apply pack #1 with sign-in and staff accounts, branding, first CI run on GitHub | 0.5 | 1 | 3 | 1.25 | 0.42 |
| WP5 Slice 1 walking skeleton: staff create classes, public schedule with seats left | 1 | 1.5 | 3 | 1.67 | 0.33 |
| WP6 Slice 2 booking: sign-up, book, my bookings, cancel up to 24 h before, no overbooking | 1 | 2 | 4 | 2.17 | 0.50 |
| WP7 Slice 3 waitlist and attendance: join when full, automatic promotion, roster, attendance | 1 | 2 | 4 | 2.17 | 0.50 |
| WP8 Release review (full QA, security and code review) and documentation (P11–P14) | 0.5 | 1 | 2 | 1.08 | 0.25 |
| WP9 UAT, A3 and the local deploy-prep rehearsal (compose, restore and rollback drills) | 0.5 | 1 | 2 | 1.08 | 0.25 |
| WP10 Project management: status updates, M3/M4 demos, retros, usage and metrics reports | 0.5 | 0.75 | 1.5 | 0.83 | 0.17 |
| **Total** | 7.25 | 13.25 | 27.5 | **14.6** | 1.15 (√Σσ²) |

**Range:** about **12–17 factory sessions** (E ± 2σ = 14.6 ± 2.3). The packages share the same unknowns (first run of the factory end to end, first CI run of pack #1), so their errors are likely correlated. Summing σ instead gives 14.6 ± 6.8, about 8–21 sessions, so treat **21 sessions** as the realistic upper bound. The estimate covers the full track. The review loop (code, security, design and a11y reviews, fixes by a different agent, re-review) is included in each slice package.

**Price:** $0 (factory pilot; no invoice).

**Running costs (client pays):**
- **During the pilot: $0/month.** It runs on the owner's Mac. CI runs on GitHub-hosted standard runners, which are free for public repositories ([GitHub Docs: GitHub Actions billing](https://docs.github.com/en/billing/managing-billing-for-github-actions/about-billing-for-github-actions); [GitHub Docs: Actions runner pricing](https://docs.github.com/en/billing/reference/actions-runner-pricing), both accessed 2026-12-21).
- **If it is later put online (not committed):** about $6–10/month for one small VPS with Docker Compose (e.g., Hetzner CX23 ≈ €5.49/month + €0.50 IPv4, excl. VAT, per the factory's `stack-selection.md` ⚠️ prices change), plus a domain if wanted ⚠️ (not priced). That needs its own X-cost/X-provision approval and an A4.

## 6. Acceptance
Deliverables are accepted through UAT against the agreed acceptance criteria (see the UAT plan). Defects found in UAT are fixed at no cost; new requests follow change control. Each slice is also accepted by the product-owner review against its acceptance criteria, with gate evidence, before it counts as done.

## 7. Change control
Changes after M1 go through a change request: impact on scope, cost, schedule; approved in writing before work starts. In the pilot the factory owner, acting as the client, raises and approves change requests (`/factory-approve studio-booking CR-nn`). Approved changes to the spec or design are re-approved at A1/A2 through `approvals.mjs diff`.

## 8. Support and warranty
Pilot: no warranty period, support channel or response targets, because nothing goes live in the committed scope. Defects found after A3 are logged and fixed through the review loop as factory work. If the owner later puts the app online, a support plan (`core/templates/docs/support-plan.md`: warranty, severity targets, maintenance cadence, handover of accounts) is agreed with that cost decision.

## 9. Payment terms
None. The pilot is free ($0), with no deposit and no milestone payments.

## 10. Responsibilities
**Client (the factory owner, acting as the studio owner):** answer discovery questions, approve A0, A1, A2 and A3, give feedback at demos, run UAT and sign it off, raise change requests in writing, decide on any later hosting cost. No content or photos are expected (PA-05).
**Factory:** everything in Deliverables, the pilot's usage and defect records, and raising any cost, external account or destructive action for approval before it happens.

## 11. Main risks
| # | Risk (Cagan type) | Effect | Mitigation |
|---|---|---|---|
| R1 | Seat allocation and automatic waitlist promotion go wrong under concurrent bookings and cancellations (feasibility) | Overbooked class, or a seat lost or given out of order | Allocation enforced in the database, concurrency tests in slices 2 and 3, a state model for booking and waitlist reviewed at A2 |
| R2 | First end-to-end factory run: defects in pack #1 application, the first GitHub CI run (`ci_verified: false`) or visual baselines across architectures (feasibility) | Rework in slice 0, estimate drifts toward P | Slice 0 first, defects logged in the factory pilot log and fixed in the factory before the next phase |
| R3 | The public schedule needs search visibility, a known weakness of pack #1's client-rendered pages (value) | Fewer customers find classes through search | Weighed openly at P3b and stated at A1, with what is given up |
| R4 | Privacy obligations for customer accounts across the US states, EU and UK (viability) | More work in WP1 and the slices (rights requests, retention) | Legal pack applied in discovery, obligations become ACs before A1 |
| R5 | Cancellation deadline and other date/time rules are ambiguous (usability) | Customers wrongly blocked or allowed to cancel | Rules set in discovery with explicit ACs and tests at the edges |
| R6 | A discovery answer needs a paid or external service (viability) | Cost or account outside the committed scope | Raised as X-cost/X-provision with an updated estimate, never absorbed |
| R7 | Estimate is uncalibrated and the factory's plan has usage limits | Calendar time and effort above the range | Quote the 21-session upper bound; track `usage.mjs` and `metrics.mjs` per phase and slice |
| R8 | Public repository exposes a secret or personal data | Leak | Secret scanning in the gates, `.env.example` only, test data only (PA-06) |

Signatures / acceptance: the factory owner, acting as the studio owner (client), records acceptance as approval **A0** with `/factory-approve studio-booking A0`. Date: on approval.
