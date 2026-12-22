# ZAP baseline rules: reasons for every IGNORE

| Rule | Why it's ignored | Re-check when |
|---|---|---|
| 10049 Non-Storable Content | Deliberate: `index.html` is `Cache-Control: no-store` because it carries a per-request CSP nonce (stale copies would break styles); assets are cacheable | Caching strategy changes |
| 10109 Modern Web Application | Informational: detects that the site is an SPA | Never (not a vulnerability) |
| 10110 Dangerous JS Functions | Matches `bypassSecurityTrustHtml(` in Angular's framework bundle (the API's own definition). App code never calls `bypassSecurityTrust*` or sets `innerHTML` (security checklist; grep in review) | Any app code adds sanitizer bypasses |
| 90004 Spectre site isolation (COEP) | Cross-Origin-Embedder-Policy is intentionally not set: payment iframes (e.g., Stripe) don't support cross-origin isolated pages. CORP and COOP **are** set (asserted by `e2e/tests/app/security-headers.spec.ts`) | The payment provider supports COEP |
