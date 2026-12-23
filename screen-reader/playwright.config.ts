import { devices } from '@playwright/test';
import { withGuidepup } from '@guidepup/playwright';

// NVDA with Chromium on Windows; VoiceOver with Safari's engine when run on a Mac.
export default withGuidepup({
  testDir: 'tests',
  timeout: 4 * 60_000,
  retries: 1,
  forbidOnly: !!process.env['CI'],
  reporter: [['list'], ['html', { open: 'never' }]],
  use: { baseURL: 'http://localhost:4300', screenshot: 'only-on-failure' },
  webServer: { command: 'node server.mjs', url: 'http://localhost:4300' },
  projects: [
    process.platform === 'darwin'
      ? { name: 'voiceover', use: { ...devices['Desktop Safari'] } }
      : { name: 'nvda', use: { ...devices['Desktop Chrome'] } },
  ],
});
