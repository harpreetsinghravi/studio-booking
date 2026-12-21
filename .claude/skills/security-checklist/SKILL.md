---
name: security-checklist
description: Factory security review checklist, organised by OWASP Top 10:2025 with OWASP ASVS 5.0 chapter references and the OWASP API Security Top 10, for every stack pack (pack #1 Angular/Spring/PostgreSQL notes inline). Covers access control and BOLA, SSRF, misconfiguration, software supply chain, crypto, injection, insecure design, authentication and sessions, integrity (webhooks, deserialization, SRI), logging and alerting, exceptional conditions, file handling, business logic, payments and secrets. Load for security reviews (G9, P12) and design threat models.
user-invocable: false
---

# Security review checklist (v0.2, 2026-12-20)

Standards (verified 2026-12-20): **OWASP Top 10:2025** (top10.owasp.org: A01 Broken Access Control incl. SSRF · A02 Security Misconfiguration · A03 Software Supply Chain Failures (new) · A04 Cryptographic Failures · A05 Injection · A06 Insecure Design · A07 Authentication Failures · A08 Software or Data Integrity Failures · A09 Security Logging & Alerting Failures · A10 Mishandling of Exceptional Conditions (new)) and **OWASP ASVS 5.0.0** (May 2025; chapters V1–V17, cheatsheetseries.owasp.org/IndexASVS). Background: `docs/research/security-research.md`. Severity: critical/high block release.

**A01 Broken access control** (ASVS V8 Authorization, V4 API)
- [ ] Every endpoint/route has an explicit rule; deny by default. Pack #1: URL matcher and/or `@PreAuthorize`.
- [ ] Object-level checks (BOLA): queries for owned data filter by the current user/owner; path ids never trusted alone.
- [ ] Role-negative and ownership-negative tests exist for every restricted endpoint (G4).
- [ ] No mass assignment: request DTOs exclude id, owner, role, status (unless the action allows it); version handled explicitly.
- [ ] **SSRF** (now in A01): any server-side fetch of a user-influenced URL (webhook targets, image/URL import, link previews) uses an allow-list of hosts and schemes, blocks private/link-local addresses, follows no redirects to new hosts, and sets timeouts.

**A02 Security misconfiguration** (ASVS V13 Configuration, V3 Web Frontend)
- [ ] Production profile: API docs/Swagger off; actuator/admin endpoints only `health,info` and not public; debug off.
- [ ] Security headers on HTML: CSP without `unsafe-inline` scripts (Trusted Types where the pack uses them), HSTS at the edge, `frame-ancestors 'none'`, nosniff, Referrer-Policy, Permissions-Policy.
- [ ] Cookies: HttpOnly, Secure (prod), SameSite set; CORS closed unless required, never `*` with credentials.
- [ ] Containers run as non-root, read-only where possible, `no-new-privileges`; default credentials absent.

**A03 Software supply chain failures** (ASVS V15 Secure Coding and Architecture)
- [ ] Lockfiles committed and used (`npm ci`, Maven wrapper with pinned plugin versions); no floating `latest` tags in builds.
- [ ] CI actions pinned to commit SHAs; workflows least-privilege `permissions`; secrets only in environments; images built in CI with SBOM + provenance.
- [ ] Scanners clean: Trivy fs + image, `npm audit --omit=dev --audit-level=high`, no critical/high unwaived (G6); waivers expire.
- [ ] Third-party browser scripts minimised, loaded from pinned origins in CSP; SRI where the file is static.

**A04 Cryptographic failures** (ASVS V11 Cryptography, V12 Secure Communication, V14 Data Protection)
- [ ] TLS everywhere outside localhost (edge terminates TLS 1.2+); no mixed content.
- [ ] Passwords via adaptive hashing (pack #1: `DelegatingPasswordEncoder`); tokens/ids from a CSPRNG; no custom crypto.
- [ ] Sensitive data at rest identified (PII classification); backups encrypted by the provider; secrets never in the database in plain text.

**A05 Injection** (ASVS V1 Encoding and Sanitization)
- [ ] No string-built SQL/JPQL; parameter binding/Specifications only; `ORDER BY` fields whitelisted.
- [ ] Output encoding by the framework; no `innerHTML`/`bypassSecurityTrust*`/`set:html` with untrusted data without justification.
- [ ] No shell/command execution with user input; template and header injection prevented (no CRLF in headers).

**A06 Insecure design** (ASVS V15, V2 Validation and Business Logic)
- [ ] Threat model exists and its mitigations are implemented and tested (architecture-expertise threat-modeling.md).
- [ ] **Business-logic abuse:** prices, totals, discounts and stock are computed server-side; workflow steps can't be skipped or replayed; per-user limits on costly actions (sign-ups, emails, coupon attempts).
- [ ] Pagination maximum and request size limits enforced.

**A07 Authentication failures** (ASVS V6 Authentication, V7 Session Management)
- [ ] Login rate limit + account lockout; enumeration-safe messages; password policy (length ≥ 12, breached/common list).
- [ ] Session rotated on login; logout invalidates the session; idle timeout set; CSRF on state-changing requests (SPA token pattern).

**A08 Software or data integrity failures** (ASVS V2, V4)
- [ ] Webhooks (payments, CMS) verify signatures and timestamps, process idempotently, and are the only source of "paid"/"fulfilled" states.
- [ ] No unsafe deserialization of untrusted data; JSON binding rejects unknown properties.
- [ ] Optimistic locking (ETag/If-Match) on concurrently edited resources.

**A09 Security logging & alerting failures** (ASVS V16 Security Logging and Error Handling)
- [ ] Security events logged with correlation id: login success/failure, lockout, authorisation denials, admin actions, payment webhooks.
- [ ] PII, secrets, tokens and passwords never logged; logs structured (JSON) in production.
- [ ] An alert path exists for repeated failures/lockouts and 5xx spikes (documented in the runbook even if manual at MVP).

**A10 Mishandling of exceptional conditions** (ASVS V16)
- [ ] Errors fail closed (an exception in an authorisation or payment check denies, never allows).
- [ ] One global error handler returns RFC 9457 problems without stack traces, SQL or class names.
- [ ] Transactions roll back on failure; partial writes impossible across multi-step operations; external calls have timeouts and bounded retries.

**File handling** (ASVS V5, when uploads exist)
- [ ] Size and type limits (content sniffing, not extension); stored outside the web root or in object storage with generated names; served with `Content-Disposition` and correct type; images re-encoded.

**Payments** (consumer packs, ADR-013)
- [ ] Card data only in the processor's embedded fields/hosted page (SAQ A eligible); our servers never receive PANs; CSP allows only the processor's origins.

**Secrets & data**
- [ ] No credentials, keys or tokens in code, config, tests, Docker files, workflows or logs (gitleaks clean); `.env` git-ignored; `.env.example` dummy only.
- [ ] Destructive migrations follow expand/contract and have approval (X-db-destructive).

Also check the **OWASP API Security Top 10 (2023)** for API-heavy apps: object/function-level authorisation, property-level authorisation (mass assignment), unrestricted resource consumption, sensitive business flows.
