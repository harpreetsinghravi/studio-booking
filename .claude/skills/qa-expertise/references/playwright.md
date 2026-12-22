# Playwright E2E (1.66)

Sources: playwright.dev: Best practices, Authentication, Test fixtures, Retries, Trace viewer, CI, Release notes 1.64–1.66 (Node 22/24/26 supported; Node 20 no longer tested as of 1.65).

## 1. Layout (`e2e/` in the app repo)
```
e2e/
  playwright.config.ts
  fixtures/        # test.extend: api client, data factories, makeAxeBuilder, per-role pages
  setup/auth.setup.ts   # logs in each role via the API, writes playwright/.auth/<role>.json (gitignored)
  pages/           # thin page objects ONLY for repeated multi-step interactions (no assertions inside)
  tests/<feature>/<story>.spec.ts
```

## 2. Config essentials
```ts
export default defineConfig({
  testDir: './tests',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,          // a pass-on-retry is reported as flaky (see §6)
  workers: process.env.CI ? 2 : undefined,
  reporter: [['html', { open: 'never' }], ['junit', { outputFile: 'results/junit.xml' }]],
  use: { baseURL: process.env.E2E_BASE_URL ?? 'http://localhost:8080', trace: 'on-first-retry',
         screenshot: 'only-on-failure', locale: 'en-GB', timezoneId: 'UTC' },
  projects: [
    { name: 'setup', testMatch: /.*\.setup\.ts/ },
    { name: 'chromium', use: { ...devices['Desktop Chrome'] }, dependencies: ['setup'] },
    { name: 'firefox', use: { ...devices['Desktop Firefox'] }, dependencies: ['setup'] },   // nightly
    { name: 'webkit',  use: { ...devices['Desktop Safari'] },  dependencies: ['setup'] },   // nightly
    { name: 'mobile',  use: { ...devices['Pixel 7'] },         dependencies: ['setup'] },   // nightly, smoke-tagged
  ],
  webServer: undefined, // the stack is started by docker compose in CI (gate script), not by Playwright
});
```
Fix the locale and time zone so date text is deterministic.

## 3. Locators and assertions
- Priority: `getByRole(role, { name })` → `getByLabel` → `getByPlaceholder` (rare) → `getByText` → `getByTestId` (last resort; document why). Never CSS classes or XPath.
- Scope with chaining: `page.getByRole('row', { name: /T-1042/ }).getByRole('button', { name: 'More actions' })`.
- Only web-first assertions: `await expect(locator).toHaveText(...)`, `toBeVisible()`, `toHaveURL()`. Never `expect(await locator.isVisible())`. Use `expect.poll` for eventually-consistent API checks.
- Aria snapshots (`toMatchAriaSnapshot`) for structural checks of key regions (header, table headers). Note 1.66 adds `[required]` to snapshots.
- No `waitForTimeout`. No arbitrary sleeps.
- Lint: `@typescript-eslint/no-floating-promises` + `tsc --noEmit` in CI (playwright.dev best practices).

## 4. Authentication per role
Setup project logs in **via the API** (`request.post('/api/v1/auth/login')` after fetching `/api/v1/auth/csrf`, sending `X-XSRF-TOKEN`) for each role and saves the storage state. Specs choose a role with `test.use({ storageState: 'playwright/.auth/agent.json' })`. Use two browser contexts for interaction between roles (agent replies → customer sees it). When tests mutate shared per-user state, use per-worker accounts (worker-scoped fixture, docs pattern).

## 5. Tagging and traceability
`test('agent resolves a ticket with a resolution note', { tag: ['@US-04', '@AC-04.2', '@smoke'] }, async ...)`. Use `test.step()` for Given/When/Then readability. `--grep @smoke` for the fast PR subset, the full suite nightly and at release.

## 6. Flake policy
- A test that fails then passes on retry is **flaky**: the report lists it, and the QA agent fixes the root cause in the same slice (usually a missing web-first assertion, shared data, or animation/race), or quarantines it with `test.fixme('reason + issue link')` and a waiver in `.factory/waivers.md`. ≤ 2% flaky rate across the last 20 CI runs (tracked in metrics).
- Common root causes: asserting before navigation completes (assert the URL or heading first), data collisions (unique data), toasts covering buttons (assert, then dismiss), time-dependent text (fixed time zone, `page.clock` for time-based UI).

## 7. CI
Install only the needed browsers (`npx playwright install chromium --with-deps` on PRs). Upload the HTML report and traces as artifacts on failure. Shard (`--shard=1/2`) only when the suite exceeds about 10 minutes.
