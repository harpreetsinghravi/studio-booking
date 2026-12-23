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
  // VoiceOver with Safari's engine on a Mac, NVDA with Chromium on Windows.
  projects: [
    process.platform === 'darwin'
      ? { name: 'voiceover', use: { ...devices['Desktop Safari'] } }
      : { name: 'nvda', use: { ...devices['Desktop Chrome'] } },
  ],
});
