# Micro-retros (one per increment, at most 10 lines)

## 0a (2026-12-22)
- Gate failures before review: E2E (4 tests), then G6-secrets twice and G2-backend-format once (invented passphrases in tests; an edit not formatted). All environment or agent errors, none were product bugs.
- Review: 3 rounds, 38 findings recorded (15 major, 0 blockers). The gate was green before the review started, so every major was invisible to it.
- Root causes: standards violations in the pack template (logging, XFF, bcrypt limit), concurrency never tested (lock-out, outbox), component-library defaults (labels, focus, buttons), fixes that caused new findings (announcer text, dialog height at one size only).
- Worked well: reviewers proving findings with probes; a separate fixer; re-review on a rebuilt stack.
- Improvement: backport fixes and their tests to the pack (factory work-queue task 20); run format and secret scan before every commit of test code; ask fixers to test 200% text and short windows in the first round.

## 0b (2026-12-22)
- Gate: first pass on the first try; later failures were a count taken too early in a test, two specs with too little time for two emails, and one intermittent axe failure (OI-B10, unexplained).
- Review: 2 rounds, 17 findings (3 major, 0 blockers), against 38 (15 major) in 0a. One major was a screenshot made by the orchestrator in an impossible state.
- Root causes: a configuration that was never checked for effect (database timeouts, from 0a), answers lost after the server had saved, screens for refused actions.
- Worked well: 0a's lessons in the build hand-off; reviewers' concurrency storms; attaching axe's data to failures.
- Orchestrator errors: blamed load for an intermittent failure before testing the idea; one commit message said "gate passed" when it hadn't (corrected before any push).
- Improvement: assert configuration by its effect, not its presence; stub refusals only where the real server would give them; read a gate result before writing the commit.
