# Stack decision: Studio Booking

Method: factory `docs/architecture/stack-selection.md` (ADR-012, ADR-013), `stacks/catalog.yaml`. Architect, P3b, 2026-12-21. Prices were checked on the official pages on **2026-12-21** unless marked ⚠️. For approval at **A1**, together with the SRS.

## In two minutes
- **Stack:** pack `angular-spring-postgres` (status **supported**): Angular 22 + Material, Spring Boot 4.2 on Java 25, PostgreSQL 18 + Flyway, all in Docker Compose. This is the pack the proposal assumed (PA-04), so there is no pack track and **no change to the estimate**.
- **Hosting now (committed scope, through A3):** the owner's Mac. **$0 a month, $0 over 12 months.** No new accounts; the public GitHub repository is already pre-authorised.
- **Hosting later (only if you approve going online at A4):** one small VPS with 2 vCPU and 4 GB, plus free off-site backups, a free email tier and a domain. That comes to **about $5.50 to $8 a month** (about $66 to $95 a year). Today's preferred option is OVHcloud VPS-1 at $4.54 a month. The alternative is Hetzner CX23 at €5.99 a month, which is not available to order today. Both are under the ~$10 ceiling. The later step needs four accounts, each with its own approval.
- **Search visibility (proposal R3):** the public pages stay client-rendered, as the pack builds them. From slice 1 they are built so that server-side rendering can be switched on later. Nothing goes public in the committed scope, and the content is labelled sample data, so search visibility is worth nothing until A4. If search matters at go-live, the factory adds an optional SSR module to pack #1 before A4 (§5). It costs $0 a month on the same VPS. **What you give up until then:** bots and link previews that do not run JavaScript see a generic page.
- **Your decision at A1:** approve the pack, the $0 local hosting, the SEO deferral (with every page marked `noindex` until A4, NFR-29) and **Mailpit**, the free local test mailbox, which is the one tool outside pack #1 (§6). The later hosting figures are for information only. Spending money is a separate A4/X-cost decision.

**Archetype:** `public-web-app` (idea brief; coverage `COVERED`, 2026-12-21).
**Assumed volume (Q-03, PA-03):** ~1,000 visitors a month · ≤ 300 customer accounts · 2 staff (1 admin, 1 teacher) · ~15 classes a week (~780 a year) · ~600 bookings a month · roughly 10,000 emails a year (SRS §5 estimate, ~830 a month) · 1 editor role (staff screens), no CMS.

## 1. Hard constraints (pass/fail)
| # | Constraint | Source (SRS ids) |
|---|---|---|
| HC-1 | $0 a month in the pilot. No paid service and no new external account except the pre-authorised public GitHub repository | PA-01, PA-07, SRS §2.4 |
| HC-2 | The whole app runs with one `docker compose up` on the owner's Mac (Apple silicon), configured only by environment variables, with no external service. Email goes to a local test mailbox | NFR-21, ASSUMPTION-14 |
| HC-3 | Only a `supported` factory pack may build it. Custom, distinctive design, never a template or site builder | SRS §2.4, ADR-012, ADR-013 |
| HC-4 | Server-side transactional logic: atomic seat check, write and promotion per class (no overbooking under 20 concurrent requests); scheduled jobs (waitlist closure within 5 min, daily retention run, catch-up after downtime); all deadlines computed on the server in America/New_York | FR-27, FR-44, FR-45, FR-86..89, NFR-03, NFR-04, NFR-06, NFR-09 |
| HC-5 | Accounts for customers and staff with server-side role and ownership checks, NIST 800-63B-4 passwords, secure session cookie and CSRF, rate limits | NFR-10..NFR-13, FR-09..FR-25, FR-73..FR-81 |
| HC-6 | No scripts, fonts, images or other resources from other origins; CSP `self`; only strictly necessary cookies | NFR-15, ASSUMPTION-13 |
| HC-7 | If it goes online later: about $10 a month or less, as a separate decision. HTTPS + HSTS off localhost | PA-01, Q-01, NFR-24 |
| HC-8 | WCAG 2.2 AA on every screen; Core Web Vitals in lab (LCP ≤ 2.5 s, INP ≤ 200 ms, CLS ≤ 0.1); API p95 < 500/800 ms on 2 vCPU / 4 GB | NFR-18, NFR-02, NFR-01 |

**Not a hard constraint: search-engine indexing.** No FR or NFR requires it. The proposal lists it as a value risk (R3) to be weighed openly here. It is scored under "Perf/SEO/a11y" and handled in §5.

## 2. Infrastructure services (compose, don't reinvent)
| Need | Now (pilot, owner's Mac) | Later (only if A4 approves going online) | Monthly cost now / later |
|---|---|---|---|
| Application runtime | Docker Desktop on the Mac running the pack's compose stack (db, api, web). Free for personal use and for small businesses with fewer than 250 employees and under $10 million revenue [S1] | One VPS with Docker Compose running the pack's `docker-compose.prod.yml` plus the Caddy TLS edge (HTTPS + HSTS, NFR-24). Preferred: **OVHcloud VPS-1**, 2 vCores, 4 GB, 40 GB NVMe, unlimited traffic, IPv4 included, "starting at $4.54/month" [S2] ⚠️ billing term and US data-centre city not stated on the page. Runner-up: **Hetzner CX23**, 2 vCPU, 4 GB, 40 GB, 20 TB, €5.99/month incl. IPv4, excl. VAT, EU only (NBG1/HEL1), "currently unavailable" today [S3] | $0 / $4.54 (OVH) or €5.99 ≈ $7.01 (Hetzner, FX ⚠️) |
| Database | PostgreSQL 18 container (pack) | Same container on the VPS. A managed database is not needed at this volume (~15,000 identified bookings at steady state, SRS §5) | $0 / $0 |
| Email | **Mailpit**, a local SMTP catcher (MIT licence, `axllent/mailpit`, arm64 image, web UI and test API) [S4]. Nothing reaches real addresses (ASSUMPTION-14). It is **not part of pack #1**: see §6 | A transactional provider over SMTP, e.g. Resend Free: 3,000 emails/month, 100/day, 30-day retention [S5] ⚠️ commercial-use terms not stated on the pricing page. Expected load ~830/month. Busy days such as a class cancellation stay under 100/day; overflow waits in the outbox retries (NFR-08) | $0 / $0 |
| Backups (NFR-07 RPO ≤ 24 h; NFR-17 ≤ 30 days) | Daily `pg_dump` on the Mac, kept 30 days (operator runbook) | The same daily dump, copied off the host to **Backblaze B2**: first 10 GB always free, then $6.95/TB/month [S6]. 30 compressed dumps of this database are far below 10 GB ⚠️ size estimate. OVH's included weekly backup [S2] does not meet RPO ≤ 24 h, so it is not relied on | $0 / $0 |
| Source and CI | Public GitHub repository (pre-authorised, PA-07). Standard GitHub-hosted runners are free in public repositories [S7] | Same. Images are built in CI and pulled by digest (pack default) | $0 / $0 |
| Domain | None | A `.com` at an at-cost registrar ≈ $11.17/year after the 1 Nov 2026 .com wholesale rise [S8] ⚠️ secondary source | $0 / ≈ $0.93 |
| Payments, CMS, CDN, analytics | None: payment at the studio; staff screens are the back office; no third-party origins (NFR-15) | None | $0 / $0 |

Processors such as VPS, email and backup storage each need a processor agreement before they receive personal data (L-36, `docs/legal/obligations.md`). That is part of the A4 decision.

## 3. Options

Scores run from 1 to 5, weighted per stack-selection §2: TCO 25 % · factory support 20 % · owner operability 15 % · security and compliance 15 % · perf/SEO/a11y 15 % · lock-in 10 %.

| Option (pack) | Hard constraints | TCO 12 months (itemised) | Support | Operability | Security | Perf/SEO/a11y | Lock-in | Score |
|---|---|---|---|---|---|---|---|---|
| **A. `angular-spring-postgres`, client-rendered public pages, built ready for SSR (recommended)** | All pass | **Pilot:** Mac (owned) $0 + Docker Desktop $0 + GitHub repo and Actions $0 + Mailpit $0 = **$0**. **Later (OVH):** 12 × $4.54 = $54.48 + B2 $0 + email $0 + domain $11.17 = **$65.65 (≈ $5.47/mo)**. **Later (Hetzner):** 12 × €5.99 = €71.88 ≈ $84.10 + $0 + $0 + $11.17 = **≈ $95.27 (≈ $7.94/mo)** | 5 (supported) | 5: task-focused custom staff screens; the factory operates | 5: the pack's proven baseline (session + CSRF, authz tests, G6 scans); static SPA plus one API | 3: WCAG and CWV met; Google renders JS, but non-JS bots see only the shell | 5: open source, Compose, any VPS | **4.70** |
| B. `angular-spring-postgres` + Angular SSR (`@angular/ssr`) for public routes from slice 1 | HC-3 at risk: SSR is outside the pack today ("CSR only. No SSR in the MVP", angular-expertise) and must first become a gated pack module | Same as A ($0 pilot; $65.65 to $95.27 later). Node SSR runs in the same VPS's spare RAM ⚠️ estimate. One-time factory work: ~1–2 sessions ⚠️ for the pack module | 3 (like incubating until the module is green on the gate contract) | 4: one more runtime for the operator | 4: adds a Node server runtime to patch and harden | 5: full HTML for every bot; best LCP | 5 | **4.30** |
| C. `nextjs-payload` (candidate) | **Fails HC-3** unless the owner changes it at A1 and starts the pack track | Hosting as A (Node + Postgres on the same VPS). Pack track ~2–4 sessions ⚠️, which raises the expected estimate from ~17.7 to ~20–22 sessions (re-estimate in `docs/spec/backlog.md`) | 1 (candidate) | 3: Payload's generic admin would by default list all users, against FR-90 (no customer list); staff workflows such as roster and attendance are custom anyway | 3: no factory security baseline yet | 5: native SSR | 4: Payload-shaped data and admin | **3.50** |
| D. `astro-static` (candidate), alone or as the public front for A | **Fails HC-4** (no server-side transactional logic beyond edge functions, catalog.yaml) and HC-3. As a hybrid front it means two frontends and two design systems, and a build-time schedule is stale for "seats left" (FR-02) | Not computed (eliminated) | — | — | — | — | — | eliminated |
| E. `astro-commerce` (candidate) | **Fails HC-1/HC-2** (Cloudflare Workers + Neon need external accounts and can't run as one local compose), HC-3, and the archetype is online-store | Not computed (eliminated). Indicative $0–5/mo per catalog.yaml, not re-checked | — | — | — | — | — | eliminated |

Arithmetic for A: 5×0.25 + 5×0.20 + 5×0.15 + 5×0.15 + 3×0.15 + 5×0.10 = 1.25 + 1.00 + 0.75 + 0.75 + 0.45 + 0.50 = 4.70. For B: 1.25 + 0.60 + 0.60 + 0.60 + 0.75 + 0.50 = 4.30. For C: 1.25 + 0.20 + 0.45 + 0.45 + 0.75 + 0.40 = 3.50.

**Where the ranking flips.** Cost never flips it: every option costs $0 in the pilot and lands on the same ~$5.50–8 VPS later. The flip is about the pack. Once an SSR module exists in pack #1 and is green on the gate contract, B's support score rises to 5 and B ties A at 4.70. From then on the choice depends only on whether search visibility is a go-live requirement (§5, trigger T1). Search traffic, not visitor volume, decides it.

**Hosting options rejected for "later":** Hetzner US locations (Ashburn/Hillsboro) start at CPX11 (2 vCPU, 2 GB) for €17.99/month, and Hetzner EU Regular Performance CPX22 (2 vCPU, 4 GB) costs €16.99–19.99 [S9]. Both exceed the ~$10 ceiling (HC-7). Managed container platforms (catalog: $15–40/month) are above the ceiling too.

## 4. Foundation modules
| Module (pack `stack.yaml`) | Keep? | Requirement that needs it (or why removed) |
|---|---|---|
| `auth` (not optional) | **Keep** | Customers and staff sign in with email + password, session cookie + CSRF, and the first admin is bootstrapped from the environment (FR-09..FR-25, FR-73, NFR-10..NFR-12). Built on top of it in the slices: self sign-up with email confirmation, password reset, the NIST blocklist, link tokens and the per-IP limit. The pack does not ship those |
| `user-admin` (optional) | **Keep, and adapt in slice 0** | The admin manages staff accounts in the app (FR-73..FR-81, BR-10, US-01..US-05). The pack module's list/create/edit/deactivate screens, paging, ETags, admin guard and tests are the starting point. Changes needed: (1) list and search **staff accounts only**, because staff must never get a customer list (FR-90); (2) "create" becomes an **invite** with a 72-hour set-password link, never an admin-set password (FR-74, ASSUMPTION-21); (3) roles `ADMIN`/`TEACHER` replace `ADMIN`/`USER` (Q-08); (4) deactivation is permanent and erases email and password (FR-77, ASSUMPTION-28). P4 decides how staff and customer accounts are modelled (SRS §5); if P4 separates them, this module's tables are renamed, not rebuilt |

Needed but not modules of the pack (P4 designs them): email outbox and sending (Spring Boot's mail starter; Mailpit locally, §6), scheduled jobs (Spring scheduling, single instance, so no distributed lock), and the daily `pg_dump` backup with a closure log (operator runbook, NFR-07, NFR-17).

## 5. Search visibility (proposal R3): the trade-off and its mitigation
**What a client-rendered page gives up.** Google renders JavaScript with headless Chromium and indexes the rendered HTML. It reads titles, meta descriptions and JSON-LD set by JavaScript, provided links are real `<a href>` and routes use the History API, not `#` fragments. Google itself still calls server-side or pre-rendering "a great idea", because "not all bots can run JavaScript" [S10]. Until SSR is added, then:
1. Bots that do not run JavaScript see only the static `index.html` shell. That includes link previews in messaging and social apps, and some other search and AI crawlers ⚠️ (not verified per crawler).
2. A shared link to a class previews with the generic studio title and description, not the class.
3. Google indexes after a render step. Class pages last days to weeks (~15 new each week), so some may expire before they are indexed ⚠️ (reasoning, not measured). For a local studio, the studio's own name, address and map listing (outside this app) probably bring more visitors than individual class pages ⚠️ (general knowledge).
4. The first content on a slow phone waits for the JS bundle and one API call. That is a risk to LCP ≤ 2.5 s (NFR-02); G8 Lighthouse verifies it.

**Why that is acceptable now.** Nothing is public in the committed scope (proposal §2, M6 out of scope). The content is fictional and labelled "Demo studio: classes, teachers and people are sample data" (FR-07), so it **should not be indexed at all**: P4 makes a `noindex` header the default until A4 with real data. The value of search before A4 is zero, while SSR from slice 1 would put an unproven pack extension on the critical path of the first factory pilot (option B, support 3).

**Done now, inside pack #1, with no new technology** (P4/P5 turn these into design rules; most also serve accessibility):
- Path-based routes for `/`, `/classes/{id}` and the legal pages, with real `<a routerLink>` links. A unique page title per route via the router's `title` (WCAG SC 2.4.2) and a per-class meta description and canonical link via Angular's `Title`/`Meta` services.
- A meaningful static `<title>`, description and `<noscript>` text in `index.html` (studio name, what the site is, contact), so the bare shell is not empty.
- **SSR-ready code** in the public feature: no direct `window`/`document`/`localStorage`; inject `DOCUMENT`; browser-only code in `afterNextRender`; no `isPlatformBrowser` in templates (Angular SSR guide [S11]). Then switching SSR on later means configuration and a server runtime, not a rewrite.
- A small initial bundle: customer and staff areas lazy-loaded, self-hosted font (already same-origin in the pack, NFR-15).

**At A4, if search matters (trigger T1)**, done in the factory, not improvised in the app (CLAUDE.md: never improvise an unpacked stack):
1. The factory adds an optional `ssr` module to pack #1: `ng add @angular/ssr`, server routes with `RenderMode.Server` for `/` and `/classes/:id`, `RenderMode.Prerender` for legal pages and `RenderMode.Client` for the customer and staff areas, registered with `provideServerRendering(withRoutes(...))` and served by `AngularNodeAppEngine` on Node [S11]. It also updates angular-expertise (which says "CSR only" today) and gate coverage: E2E against the rendered HTML and a hydration check. Effort ~1–2 sessions ⚠️ estimate. ADR marked `needs-human-decision`.
2. The app applies it (~0.5 session ⚠️), plus `sitemap.xml`, `robots.txt` and schema.org `Event` JSON-LD per class. Google's Event rich result is current, applies in the US, requires a physical location and pages focused on one event, and excludes events that need a membership or invitation before buying a ticket [S12]. ⚠️ Whether a free customer account counts as "membership" is to be checked at A4.
3. Running cost: $0 extra on the same 4 GB VPS ⚠️ (RAM estimate: API limit 768 MB + PostgreSQL + nginx + Caddy + a Node SSR process is under 2 GB).

**The alternative not taken:** a natively server-rendered pack (`nextjs-payload`) would give full SEO from day one. It fails HC-3 today, adds ~2–4 sessions of pack track, and puts an unproven auth/security baseline under a customer-accounts app.

## 6. Recommendation
- **Option:** A, pack `angular-spring-postgres` (catalog status **supported**; `ci_verified: false`, so this app's repo makes the pack's first GitHub CI run, proposal R2). No pack track; estimate unchanged.
- **Monthly cost:** **$0 now** (12 months: $0). Later, if online: **≈ $5.50–8/month** (OVH VPS-1 path $65.65/yr; Hetzner CX23 path ≈ $95.27/yr), before any sales tax or VAT ⚠️ and with the € → $ rate assumed at 1.17 ⚠️.
- **Accounts the owner must create:** **none now.** Later, each as its own X-provision/X-cost step at A4: (1) VPS provider, (2) transactional email provider, (3) off-site backup storage (Backblaze B2), (4) domain registrar. Each provider that receives personal data needs a processor agreement first (L-36).
- **One addition outside the pack, approved by listing it here:** **Mailpit** as the local test mailbox (HC-2, ASSUMPTION-14). It is a development and test container with no production role. P4 records it in an ADR (marked `needs-human-decision` under the architect rule for technologies beyond the pack) unless the A1 approval of this document is recorded as covering it.
- **Runner-up:** B (the same pack plus SSR), which ties A once the pack's `ssr` module is green.
- **What would change the decision:**
  - **T1:** at A4 the studio says customers should find classes through search, or class links will be shared on social media → build the pack's `ssr` module before A4 (§5).
  - **T2:** more than ~3,000 emails a month or 100 a day → a pay-per-use email provider instead of the free tier, re-priced at A4. Resend Pro at $20/month would break the ceiling [S5].
  - **T3:** neither OVH VPS-1 nor Hetzner CX23 (or another 2 vCPU / 4 GB VPS at ≤ ~$10) can be ordered at A4 → test the app on a 2 GB plan against NFR-01 or ask the owner to raise the ceiling.
  - **T4:** a later need for online payment, live seat updates or many locations → re-run P3b (catalog capabilities `payments`, `real-time`).

## 7. Risks
| # | Risk | Effect | Mitigation |
|---|---|---|---|
| SR-1 | Search visibility is needed at go-live, and SSR is not yet in the pack | Go-live waits ~1.5–2.5 sessions for the `ssr` module | SSR-ready coding rules from slice 1 (§5); trigger T1 is checked at A4 planning, not at launch |
| SR-2 | Cheap 2 vCPU / 4 GB VPS plans are volatile. Hetzner's cost-optimised plans show "currently unavailable", and its 2 vCPU / 4 GB regular plan (CPX22) is €16.99–19.99 today [S3][S9], reported as €5.99 before the 2026 changes ⚠️ secondary [S13] | The later ~$10 ceiling may be hard to meet | No hosting commitment in the committed scope; OVH VPS-1 as preferred, Hetzner CX23 as runner-up; re-price at A4 (T3). The pack's compose runs on any VPS |
| SR-3 | First GitHub CI run of pack #1 (`ci_verified: false`) | Rework in slice 0 | As proposal R2: slice 0 first; defects fixed in the factory |
| SR-4 | Client-rendered public pages miss LCP ≤ 2.5 s on a throttled mobile profile | NFR-02 fails at G8 | Lazy-loaded customer/staff areas, small public bundle, one API call per public page; SSR (T1) is the fallback |
| SR-5 | An EU host (Hetzner) adds ~90–120 ms per round trip for New York users ⚠️ estimate, and a client-rendered page makes several round trips | Slower first view than a US host | A US-located VPS preferred (OVH, US city to confirm at A4) |
| SR-6 | The free email tier's terms (commercial use) are unclear | Provider change at A4 | Checked at A4 with the processor agreement; SMTP config keeps the provider swappable |

## Sources (accessed 2026-12-21)
- [S1] Docker Desktop licence: https://docs.docker.com/subscription/desktop-license/
- [S2] OVHcloud US VPS plans and prices: https://us.ovhcloud.com/vps/ ⚠️ "starting at" price; billing term and US city not stated
- [S3] Hetzner Cloud Cost-Optimized plans (CX23 €5.99 incl. IPv4, excl. VAT; "currently unavailable"; NBG1/HEL1): https://www.hetzner.com/cloud/cost-optimized ; primary IPv4 €0.50/month: https://docs.hetzner.com/cloud/servers/overview
- [S4] Mailpit: https://github.com/axllent/mailpit
- [S5] Resend pricing: https://resend.com/pricing
- [S6] Backblaze B2 pricing: https://www.backblaze.com/cloud-storage/pricing
- [S7] GitHub Actions billing ("Standard GitHub-hosted runners in public repositories" free): https://docs.github.com/en/billing/managing-billing-for-github-actions/about-billing-for-github-actions
- [S8] .com renewal ≈ $11.17 at cost after 1 Nov 2026 ⚠️ secondary: https://leanopstech.com/blog/domain-renewal-price-comparison/ ; Cloudflare Registrar at-cost model: https://www.cloudflare.com/products/registrar/
- [S9] Hetzner Cloud Regular Performance (EU and US prices): https://www.hetzner.com/cloud/regular-performance
- [S10] Google Search Central, JavaScript SEO basics: https://developers.google.com/search/docs/crawling-indexing/javascript/javascript-seo-basics
- [S11] Angular SSR and hybrid rendering guide: https://angular.dev/guide/ssr
- [S12] Google Event structured data: https://developers.google.com/search/docs/appearance/structured-data/event
- [S13] Hetzner price history ⚠️ secondary: https://betterstack.com/community/guides/web-servers/hetzner-cloud-review/
- Factory: `stacks/catalog.yaml`, `stacks/angular-spring-postgres/stack.yaml`, `docs/architecture/stack-selection.md`, `.claude/skills/angular-expertise/SKILL.md` (rendering: CSR only).
