# Testing, performance and security

Sources: official testing-fundamentals.md, component-harnesses.md, router-testing.md · angular.dev/guide/http/testing · angular.dev/guide/zoneless (testing) · Angular 22 release notes · angular.dev/best-practices/security · official deferrable-views.md.

## 1. Unit and component tests (Vitest, zoneless)
- TestBed is zoneless by default. Prefer `await fixture.whenStable()` over `fixture.detectChanges()`. TestBed enforces OnPush-compatible updates (ExpressionChanged errors reveal missing signal notifications).
- Interact through **component harnesses** (Material ships them) or Testing-Library-style queries by role and label. Never by CSS internals.
- HTTP: `provideHttpClient(withInterceptors([...]))` **before** `provideHttpClientTesting()`. Use `HttpTestingController.expectOne({method, url})`, `flush`, then `verify()` in `afterEach`. Test errors with `flush(body, {status: 500, ...})` and network errors with `req.error(new ProgressEvent('error'))`.
- Router: `RouterTestingHarness` for guards and navigation.
- What to test: store logic (signals, computed, mutation flows, error paths), interceptors, guards, form schemas (validation and server-error mapping), and dumb components' inputs/outputs and states. Don't test Angular itself.
- Coverage targets: stores and services ≥ 80% lines, overall ≥ 70% (gate G3).

## 2. Performance
- Lazy-load every feature route. `@defer (on viewport)` for below-the-fold heavy widgets (charts). `@defer (on idle)` for non-critical panels.
- `@for` always with a stable `track` (the id).
- `NgOptimizedImage` for static images.
- No expensive work in templates. Use `computed()` or pure pipes.
- Server-side pagination for all lists (max 100 per page). Virtual scrolling (`cdk-virtual-scroll-viewport`) only for long client-side lists.
- Bundle budgets in `angular.json` (initial ≤ 500 kB warning / 1 MB error as a starting point ⚠️ tune in Phase 1). Lighthouse CI performance ≥ 80 (gate G8).

## 3. Security
- Rely on Angular's sanitisation. **No `bypassSecurityTrust*`** unless reviewed and built from fixed, validated parts. No `innerHTML` with user data. No direct DOM APIs (`ElementRef.nativeElement.innerHTML`, `document.write`).
- Never concatenate user input into templates. AOT only.
- XSRF: built-in `HttpClient` support (cookie `XSRF-TOKEN` → header `X-XSRF-TOKEN`, same-origin mutating requests). The Spring backend issues the cookie.
- CSP: served by nginx with `default-src 'self'`. Use `security.autoCsp` (hashes inline scripts; CSR-compatible) ⚠️ verify in Phase 1. Add Trusted Types (`require-trusted-types-for 'script'` with Angular policies) after the spike.
- No secrets in the frontend. `environment` files hold only non-secret config.
- Auth state comes from `/api/v1/auth/me`. Never store tokens in localStorage (session cookie model).
