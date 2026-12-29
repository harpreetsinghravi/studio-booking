import AxeBuilder from '@axe-core/playwright';
import { test as base, expect, type Page, type Locator, type Route } from '@playwright/test';
import { recordNavChanges } from './nav-changes';
import { ADMIN_STATE, TEST_PASSWORD, uniqueEmail } from '../support/api';

export { ADMIN_STATE, TEST_PASSWORD, uniqueEmail };

/** What WebKit logs when Playwright's screenshot injects its style into a page with the app's CSP (confirmed). */
const SCREENSHOT_STYLE_REFUSAL =
  "console: Refused to apply a stylesheet because its hash, its nonce, or 'unsafe-inline' does not appear in the " +
  'style-src directive of the Content Security Policy.';

/**
 * What Firefox logs when a test leaves the page while a font is still loading: NS_BINDING_ABORTED (0x804B0002). A font
 * that is missing or blocked has another status and still fails the test.
 */
const FONT_LOAD_ABORTED = /downloadable font: download failed .* status=2152398850 /;

/** What Chromium logs for a request a test aborts on purpose (Firefox and WebKit log nothing). */
const ABORTED = /^Failed to load resource: net::ERR_(FAILED|CONNECTION_FAILED|CONNECTION_RESET)$/;

/** WCAG 2.2 A/AA rule tags (gate G7: zero violations of any impact). */
const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

interface Fixtures {
  /** Scans the current page state; call it after each state you want covered (initial, errors, dialogs). */
  expectAccessible: (page?: Page) => Promise<void>;
  /** Fails the test on console errors, uncaught exceptions and CSP/Trusted Types violations. */
  consoleGuard: void;
  /** The paths of the requests the test has aborted: each entry lets the console report one of them. */
  aborted: string[];
  /**
   * `route.abort()` for a request the test loses on purpose. The console may report this one request; every other error
   * still fails the test.
   */
  abort: (route: Route, errorCode?: string) => Promise<void>;
}

interface Options {
  /**
   * HTTP statuses a test provokes on purpose (the browser logs each 4xx as a console error). 401 is always
   * allowed: the start-up session check answers it for every signed-out visitor.
   */
  expectedHttpErrors: number[];
}

export const test = base.extend<Fixtures & Options>({
  expectedHttpErrors: [[], { option: true }],
  expectAccessible: async ({ page }, use, testInfo) => {
    await use(async (target = page) => {
      // Scan the settled state: mid-transition elements (e.g. Material's fading-in mat-error) report false
      // color-contrast failures at partial opacity.
      await target.evaluate(async () => {
        await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        // An animation whose element goes meanwhile is cancelled, and `finished` then rejects: that is settled too.
        await Promise.allSettled(document.getAnimations().map((animation) => animation.finished));
      });
      // A Material snackbar holds its content in an aria-hidden wrapper for its first 150 ms, then moves it into the
      // live region. Scan after the move; a wrapper that stays hidden fails here.
      await expect(target.locator('.mat-mdc-snack-bar-label > [aria-hidden="true"]')).toHaveCount(0);
      // OI-B10: what happened to the office navigation and the URL while axe was looking.
      const navChanges = await recordNavChanges(target);
      const results = await new AxeBuilder({ page: target }).withTags(WCAG_TAGS).analyze();
      const duringScan = await navChanges();
      const summary = results.violations.map(
        (v) => `${v.id} (${v.impact}): ${v.help} → ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`,
      );
      if (results.violations.length > 0) {
        // The summary names the element; the attachment says which checks failed and with what data, and shows the DOM
        // at the time of the scan (the failure screenshot is taken later).
        await testInfo.attach('axe-violations', {
          contentType: 'application/json',
          body: JSON.stringify({ violations: results.violations, duringScan, html: await target.content() }, null, 2),
        });
      }
      expect(summary, 'axe WCAG A/AA violations').toEqual([]);
    });
  },
  aborted: async ({}, use) => {
    await use([]);
  },
  abort: async ({ aborted }, use) => {
    await use((route, errorCode) => {
      aborted.push(new URL(route.request().url()).pathname);
      return route.abort(errorCode);
    });
  },
  consoleGuard: [
    async ({ page, expectedHttpErrors, browserName, aborted }, use, testInfo) => {
      const problems: string[] = [];
      const allowed = [401, ...expectedHttpErrors].map((status) => new RegExp(`status of ${status}\\b`));
      page.on('pageerror', (error) => problems.push(`pageerror: ${error.message}`));
      page.on('console', (message) => {
        if (browserName === 'chromium' && ABORTED.test(message.text())) {
          const at = aborted.indexOf(new URL(message.location().url).pathname);
          if (at >= 0) return void aborted.splice(at, 1);
        }
        if (browserName === 'firefox' && FONT_LOAD_ABORTED.test(message.text())) return;
        if (message.type() === 'error' && !allowed.some((pattern) => pattern.test(message.text()))) {
          problems.push(`console: ${message.text()}`);
        }
      });
      await use();
      // WebKit only, and only once the test has failed: Playwright's failure screenshot injects a style that the CSP
      // refuses. In a passing test, and in other browsers, the same message is a real violation.
      if (browserName === 'webkit' && testInfo.status !== testInfo.expectedStatus) {
        const reported = problems.filter((problem) => problem !== SCREENSHOT_STYLE_REFUSAL);
        problems.splice(0, problems.length, ...reported);
      }
      expect(problems, 'browser console errors (includes CSP violations)').toEqual([]);
    },
    { auto: true },
  ],
});

export { expect };

/** Below 860px the back office has a drawer instead of the side navigation, and lists are cards (navigation.md §2). */
export function isHandset(page: Page): boolean {
  return (page.viewportSize()?.width ?? Number.POSITIVE_INFINITY) < 860;
}

/** The key that moves to the next stop. Safari's Tab skips links unless the user has turned that on; Option+Tab does not. */
export function tabKey(browserName: string): string {
  return browserName === 'webkit' ? 'Alt+Tab' : 'Tab';
}

/** Signs in through the UI as the first admin (credentials from the gate's bootstrap, never stored). */
export async function signInAsAdmin(page: Page): Promise<void> {
  await signInAs(page, process.env['E2E_ADMIN_EMAIL'] ?? '', process.env['E2E_ADMIN_PASSWORD'] ?? '');
}

/** Signs in through the UI and waits for the back-office landing page (staff). */
export async function signInAs(page: Page, email: string, password = TEST_PASSWORD): Promise<void> {
  await page.goto('/sign-in');
  await page.getByLabel('Email address').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Classes' })).toBeVisible();
}

/** The signed-in admin's own row, on whichever page of the staff list it is (other tests add staff all the time). */
export async function ownStaffRow(page: Page): Promise<Locator> {
  const mine = page.getByRole('row').filter({ hasText: '(you)' });
  const next = page.getByRole('button', { name: 'Next page' });
  await expect(page.getByRole('table')).toBeVisible();
  while ((await mine.count()) === 0) {
    // Fails here, with a clear message, when the last page has been searched.
    await expect(next, 'a further page of the staff list to search for "(you)"').toBeEnabled();
    const first = page.getByRole('row').nth(1);
    const before = await first.innerText();
    await next.click();
    await expect(first).not.toHaveText(before, { useInnerText: true }); // the new page has replaced the old rows
  }
  return mine;
}
