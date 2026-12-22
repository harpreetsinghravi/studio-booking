# Performance testing with k6

Sources: Grafana k6 docs: Thresholds, Test types (smoke, average-load, stress), Scenarios, Checks · factory gate G8.

## 1. Profiles
| Profile | When | Shape | Thresholds |
|---|---|---|---|
| Smoke | Every nightly + before release | 1–2 VUs, 30 s. Proves the script and the stack work | `http_req_failed` rate < 1%, `checks` rate > 99% |
| Average load (G8) | Release (A3) + nightly | Ramp 0 → 50 VUs over 30 s, hold 2 min, ramp down. Key list, detail and create endpoints | `http_req_duration{type:read}` p(95) < 500 ms, `{type:write}` p(95) < 800 ms, `http_req_failed` < 1%, `checks` > 99% |
| Stress | On demand only (not in gates) | Step up until the SLO breaks, to know the headroom | Report only |

## 2. Script rules
- Log in once per VU in `setup()` or per-VU init using the API (CSRF cookie + header), reuse the cookie jar.
- Realistic mix and think time (`sleep(1–3)`): e.g., 70% list/search, 20% detail, 10% create/update.
- Tag requests (`tags: { type: 'read', name: 'GET /tickets' }`) so thresholds and reports are per endpoint, and URLs with ids are grouped by `name`.
- `check()` every response (status + a body assertion). Checks don't fail the run alone, so add a `checks` threshold (k6 docs).
- `abortOnFail: true` with `delayAbortEval: '10s'` on the error-rate threshold, to stop wasting time on a broken stack.
- Data: seed ≥ 10k tickets before the load profile (an SQL seed in the perf profile) so the queries are realistic. Each VU creates uniquely named data.
- Run against the docker compose production-like stack (nginx + backend + PostgreSQL), never `ng serve`.

## 3. Reporting
`k6 run --summary-export results/k6-summary.json` → the gate script parses thresholds. On a breach, report the endpoint, p95/p99, error codes, and DB evidence (`pg_stat_statements` top queries), and route to the backend-dev as a product bug.
