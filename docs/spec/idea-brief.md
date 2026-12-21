# Idea brief

Filled by the orchestrator from the idea and the owner's first answers. The product-analyst refines it in discovery. Fields marked **blocking** must be answered before stack selection (P3b).

| Field | Value |
|---|---|
| Product goal (one sentence) | Let a small pottery studio's customers see upcoming classes and book or cancel a seat themselves, and let staff run classes, rosters and attendance without phone or email back-and-forth. |
| Who it's for | Adult customers of the studio (public visitors who create an account) and studio staff (owner, teachers). |
| **Archetype** (blocking; an `archetypes` id in the factory's `stacks/catalog.yaml`, e.g. internal-business-app, public-web-app, content-site, product-catalogue, online-store, mobile-app) | `public-web-app`: public schedule, self sign-up, customer accounts, staff back office. |
| **Special capabilities** (`capabilities` ids, e.g. installable-pwa, ai-features, real-time, regulated-data, high-scale, multi-currency-i18n, payments; or none) | none (payment happens at the studio; seat counts need correct concurrency, not real-time push) |
| **Factory coverage** (output of `coverage.mjs check`: COVERED / PACK TRACK FIRST / NOT COVERED, with what it needs) | `COVERED: public-web-app` · supported packs: `angular-spring-postgres` (checked 2026-12-21) |
| Must-have capabilities (top 3–5) | 1. Public class schedule with seats left · 2. Customer account, book a seat, my bookings, cancel up to 24 h before · 3. Waitlist with automatic promotion of the first in line · 4. Staff: create classes (date, time, teacher, capacity), see who is booked, mark attendance |
| **Monthly budget for hosting and platform fees** (blocking) | $0/month now: runs on the owner's Mac through A3. Up to ~$10/month for one small VPS if it goes online later, as a separate cost decision (Q-01, owner 2026-12-21) |
| Yearly prepay acceptable? | Not decided; only relevant if it goes online |
| **Who operates it after launch, and how technical are they?** (blocking) | The studio owner, not technical: uses the staff screens only. The factory owner handles updates, backups and hosting (Q-02, owner 2026-12-21) |
| **Expected volumes** (visitors/month, records/products, transactions/month) (blocking) | ~1,000 visitors/month, 2 staff, up to 300 customer accounts, ~15 classes/week of 6–12 seats, ~600 bookings/month (Q-03, owner 2026-12-21) |
| Constraints (data location, deadlines, existing accounts, domain, brand, integrations) | Factory pilot (`docs/roadmap/pilot-plan.md` in the factory): fictional studio, the owner plays the client, price $0, no deadline. Payment at the studio, never online. Adult classes only. Jurisdictions as the owner's business: US (incl. CA, NY, MI, IN, UT, NJ), EU, UK. No domain, brand or existing accounts. |
| Out of scope | Online payments, children's classes, gift cards/memberships, native mobile apps. |
| Success measure | Customers book and cancel without contacting the studio; no class is ever overbooked; waitlist seats are filled automatically. (Pilot: app reaches A3 READY with every slice's review loop closed.) |
