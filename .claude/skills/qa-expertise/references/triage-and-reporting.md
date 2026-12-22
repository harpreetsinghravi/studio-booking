# Triage, bug reports, traceability, release QA

Sources: ISTQB defect report content (v4.0) · Google Testing Blog on flaky tests · factory quality-gates.md (G7, traceability) · Playwright trace viewer docs.

## 1. Classify every failure (use the trace first)
| Class | Signals | Action |
|---|---|---|
| Test bug | Wrong locator or expectation versus the AC, data collision, missing wait-by-assertion | Fix the test. Record it in the slice micro-retro if it's a pattern |
| Flaky | Passes on retry. Timing or data-dependent | Root-cause fix now, or quarantine + waiver (playwright.md §6) |
| Product bug | Behaviour contradicts an AC, the permission matrix, the contract or a UX spec | Bug report → orchestrator routes it to the owning dev agent |
| Spec gap | The AC is ambiguous or silent about the observed behaviour | Write it to `open-questions.md` (the product-owner answers it) |
| Environment | Stack didn't start, port clash, image pull | Report with logs. Don't mark tests failed for product reasons |

## 2. Bug report format (`.factory/reports/bugs/BUG-<n>.md`)
Title (what + where, e.g., "Customer can open another customer's ticket via URL") · Severity (S1 data loss/security, S2 Must-AC broken, S3 degraded, S4 cosmetic) · AC/US reference · Environment (commit SHA, browser) · Steps (numbered, minimal) · Expected (quote the AC) · Actual · Evidence (trace path, screenshot, trimmed logs with correlation id) · Suspected layer (FE/BE/DB/contract).

## 3. Traceability (`docs/spec/traceability.md`)
One row per AC: `US-xx | AC-xx.y | priority | test file › test title (tags) | level (E2E/IT/unit) | last result + run id`. Generated from test tags by `scripts/traceability.mjs` ⚠️ (Phase 1 task), verified by G7: every Must AC has ≥ 1 passing test, and no orphan tags.

## 4. Release QA report (`.factory/reports/qa-release-<version>.md`)
Scope and build SHA · results per suite (counts, duration, flaky list) · cross-browser and mobile results · a11y automated + manual checklist · k6 summary vs thresholds · open bugs by severity (S1/S2 must be zero to recommend release) · exploratory charter notes · **recommendation: release / release with known issues (list) / do not release**, with reasons. The release-auditor and A3 use this report.
