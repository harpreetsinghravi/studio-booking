import { type PlaywrightTestConfig, devices } from '@playwright/test';
import base from './playwright.config';

/**
 * Milestone demos: one scripted walk through the real app that leaves stills for the client page (docs/client/demos).
 * Needs a fresh, running stack, like the E2E suite:  npx playwright test --config demo.config.ts
 */
// Not defineConfig(base, …): that adds to the base's projects, and the walk must run once.
const config: PlaywrightTestConfig = {
  ...base,
  outputDir: 'test-results/demo',
  testMatch: ['demo/*.spec.ts', 'setup/*.setup.ts'],
  retries: 0,
  workers: 1,
  reporter: [['list']],
  projects: [
    { name: 'setup', testMatch: /.*\.setup\.ts/ },
    {
      name: 'desktop',
      testMatch: 'demo/*.spec.ts',
      use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 800 } },
      dependencies: ['setup'],
    },
  ],
};

export default config;
