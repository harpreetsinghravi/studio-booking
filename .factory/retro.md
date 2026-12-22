# Micro-retros (one per increment, at most 10 lines)

## 0a (2026-12-22)
- Gate failures before review: E2E (4 tests), then G6-secrets twice and G2-backend-format once (invented passphrases in tests; an edit not formatted). All environment or agent errors, none were product bugs.
- Review: 3 rounds, 38 findings recorded (15 major, 0 blockers). The gate was green before the review started, so every major was invisible to it.
- Root causes: standards violations in the pack template (logging, XFF, bcrypt limit), concurrency never tested (lock-out, outbox), component-library defaults (labels, focus, buttons), fixes that caused new findings (announcer text, dialog height at one size only).
- Worked well: reviewers proving findings with probes; a separate fixer; re-review on a rebuilt stack.
- Improvement: backport fixes and their tests to the pack (factory work-queue task 20); run format and secret scan before every commit of test code; ask fixers to test 200% text and short windows in the first round.
