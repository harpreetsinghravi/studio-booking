import AxeBuilder from '@axe-core/playwright';
import { request as playwrightRequest, test as base, expect, type Page } from '@playwright/test';

export const ADMIN_STATE = '.auth/admin.json';

/** WCAG 2.2 A/AA rule tags (gate G7: zero violations of any impact). */
const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

interface Fixtures {
  /** Scans the current page state; call it after each state you want covered (initial, errors, dialogs). */
  expectAccessible: (page?: Page) => Promise<void>;
  /** Fails the test on console errors, uncaught exceptions and CSP/Trusted Types violations. */
  consoleGuard: void;
}

export const test = base.extend<Fixtures>({
  expectAccessible: async ({ page }, use) => {
    await use(async (target = page) => {
      // Scan the settled state: mid-transition elements (e.g. Material's fading-in mat-error) report false
      // color-contrast failures at partial opacity.
      await target.evaluate(async () => {
        await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        await Promise.all(document.getAnimations().map((animation) => animation.finished));
      });
      const results = await new AxeBuilder({ page: target }).withTags(WCAG_TAGS).analyze();
      const summary = results.violations.map(
        (v) => `${v.id} (${v.impact}): ${v.help} → ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`,
      );
      expect(summary, 'axe WCAG A/AA violations').toEqual([]);
    });
  },
  consoleGuard: [
    async ({ page }, use) => {
      const problems: string[] = [];
      page.on('pageerror', (error) => problems.push(`pageerror: ${error.message}`));
      page.on('console', (message) => {
        // A 401 from the start-up session check (/auth/me) is expected when signed out.
        if (message.type() === 'error' && !/status of 401/.test(message.text())) {
          problems.push(`console: ${message.text()}`);
        }
      });
      await use();
      expect(problems, 'browser console errors (includes CSP violations)').toEqual([]);
    },
    { auto: true },
  ],
});

export { expect };

export function uniqueEmail(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}@example.com`;
}

export const TEST_PASSWORD = 'a long initial passphrase';

/**
 * Creates a fresh user through the admin API (CSRF included), so tests that change a user never touch shared
 * accounts and can run in parallel. Returns the new user's email; sign in with TEST_PASSWORD.
 */
export async function createUser(
  baseURL: string,
  displayName: string,
  roles: ('USER' | 'ADMIN')[] = ['USER'],
): Promise<string> {
  const admin = await playwrightRequest.newContext({ baseURL, storageState: ADMIN_STATE });
  try {
    await admin.get('/api/v1/auth/csrf');
    const xsrf = (await admin.storageState()).cookies.find((c) => c.name === 'XSRF-TOKEN')?.value ?? '';
    const email = uniqueEmail(displayName.toLowerCase().replace(/[^a-z]+/g, '-'));
    const response = await admin.post('/api/v1/users', {
      headers: { 'X-XSRF-TOKEN': xsrf },
      data: { email, displayName, roles, initialPassword: TEST_PASSWORD },
    });
    expect(response.status(), await response.text()).toBe(201);
    return email;
  } finally {
    await admin.dispose();
  }
}

/** Signs in through the UI and waits for the home page. */
export async function signInAs(page: Page, email: string, password = TEST_PASSWORD): Promise<void> {
  await page.goto('/login');
  await page.getByLabel('Email address').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Home' })).toBeVisible();
}
