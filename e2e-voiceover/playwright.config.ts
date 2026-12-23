import { devices } from '@playwright/test';
import { withGuidepup } from '@guidepup/playwright';

export default withGuidepup({
  testDir: 'tests',
  timeout: 4 * 60_000,
  retries: 0, // the trial has to show how reliable it is
  repeatEach: 3,
  reporter: [['list'], ['html', { open: 'never' }]],
  use: { baseURL: 'http://localhost:4300', screenshot: 'only-on-failure' },
  webServer: { command: 'node server.mjs', url: 'http://localhost:4300' },
  projects: [{ name: 'webkit', use: { ...devices['Desktop Safari'] } }],
});
