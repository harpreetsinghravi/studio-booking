import { defineConfig, devices } from '@playwright/test';

/**
 * G7: browser flows from acceptance criteria + accessibility. The stack is started by `scripts/gate.sh e2e`
 * (docker compose --profile full), not by Playwright. PRs run Chromium; nightly adds Firefox, WebKit and mobile.
 */
export default defineConfig({
  testDir: '.',
  testMatch: ['tests/**/*.spec.ts', 'setup/*.setup.ts'],
  fullyParallel: true,
  // @visual tests only run inside the Playwright image (scripts/gate.sh sets VISUAL=1): rendering must match the baselines.
  grepInvert: process.env['VISUAL'] ? undefined : /@visual/,
  forbidOnly: !!process.env['CI'],
  retries: process.env['CI'] ? 2 : 0,
  workers: process.env['CI'] ? 2 : undefined,
  reporter: [
    ['list'],
    ['html', { open: 'never' }],
    ['junit', { outputFile: 'test-results/junit.xml' }],
    ['json', { outputFile: 'test-results/results.json' }], // read by scripts/lib/traceability.mjs
  ],
  use: {
    baseURL: process.env['E2E_BASE_URL'] ?? 'http://localhost:8080',
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
    locale: 'en-GB',
    timezoneId: 'UTC',
    // Material skips its animations under reduced motion: deterministic axe scans (no mid-fade contrast)
    // and coverage of the path users with vestibular disorders get.
    contextOptions: { reducedMotion: 'reduce' },
  },
  projects: [
    { name: 'setup', testMatch: /.*\.setup\.ts/ },
    { name: 'chromium', use: { ...devices['Desktop Chrome'] }, dependencies: ['setup'] },
    { name: 'firefox', use: { ...devices['Desktop Firefox'] }, dependencies: ['setup'] },
    { name: 'webkit', use: { ...devices['Desktop Safari'] }, dependencies: ['setup'] },
    { name: 'mobile', use: { ...devices['Pixel 7'] }, dependencies: ['setup'], grep: /@smoke/ },
  ],
});
