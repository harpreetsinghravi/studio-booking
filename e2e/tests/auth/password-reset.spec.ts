import { activeStaff, post, signedInApi, TEST_PASSWORD, uniqueEmail } from '../../support/api';
import { linkIn, mailCountTo, newestMailTo } from '../../support/mailpit';
import { expect, signInAs, test } from '../../fixtures';
import { request as playwrightRequest, type Page } from '@playwright/test';

// US-06. Customers arrive in slice 2, so staff accounts stand in: SCR-06 and SCR-07 are the same for everyone.
// The 60-minute boundary (AC-06.3, AC-06.4) is a backend test: the server clock cannot be moved from here.

const NEW_PASSWORD = 'kiln shelf cobalt glaze 41';
const CONFIRMATION = 'If an account exists for this address, we’ve sent a link';

async function askForLink(page: Page, email: string): Promise<void> {
  await page.goto('/forgot-password');
  await page.getByLabel('Email address').fill(email);
  await page.getByRole('button', { name: 'Send the link' }).click();
  await expect(page.getByRole('status').filter({ hasText: CONFIRMATION })).toBeFocused();
}

/** Asks for a reset through the page and returns the emailed link (not the older invitation link). */
async function resetLink(page: Page, email: string) {
  const invitation = linkIn(await newestMailTo(email)).token;
  await askForLink(page, email);
  const mail = await newestMailTo(email, (candidate) => linkIn(candidate).token !== invitation);
  expect(mail.text).toContain('60 minutes');
  return linkIn(mail);
}

async function choosePassword(page: Page, password: string): Promise<void> {
  await page.getByLabel('New password').fill(password);
  await page.getByLabel('Confirm password').fill(password);
  await page.getByRole('button', { name: 'Set password' }).click();
}

test.describe('US-06 reset a forgotten password', () => {
  // Most tests wait for two emails in a row (invitation, then reset); the outbox sends every 15 s (NFR-08).
  test.describe.configure({ timeout: 90_000 });
  test.use({ expectedHttpErrors: [400, 422] });

  test(
    'the sign-in page leads to the reset page, which confirms and emails a 60-minute link',
    { tag: ['@US-06', '@AC-06.1', '@a11y', '@smoke'] },
    async ({ page, baseURL, expectAccessible }) => {
      const mira = await activeStaff(baseURL!, 'Mira Chen');
      await page.goto('/sign-in');
      await page.getByRole('link', { name: 'Forgot your password?' }).click();
      await expect(page.getByRole('heading', { level: 1, name: 'Reset your password' })).toBeFocused();
      await expect(page).toHaveTitle(/^Reset your password \| /);
      await expectAccessible();

      await page.getByRole('button', { name: 'Send the link' }).click();
      await expect(page.getByRole('alert')).toContainText('Enter your email address');
      await expectAccessible();

      const link = await resetLink(page, mira.email);
      expect(link.path).toMatch(/^\/set-password#token=/);
      await expectAccessible();
    },
  );

  test(
    'an unknown address gets the same message and no email',
    { tag: ['@US-06', '@AC-06.2'] },
    async ({ page, baseURL }) => {
      const unknown = uniqueEmail('zed');
      const mira = await activeStaff(baseURL!, 'Mira Chen');
      await askForLink(page, unknown);
      // A later request whose email arrives shows that the queue has moved past the unknown address.
      await resetLink(page, mira.email);
      expect(await mailCountTo(unknown)).toBe(0);
    },
  );

  test(
    'a new password from the link works, and the other session has ended',
    { tag: ['@US-06', '@AC-06.3', '@a11y'] },
    async ({ page, baseURL, expectAccessible }) => {
      const mira = await activeStaff(baseURL!, 'Mira Chen');
      const elsewhere = await signedInApi(baseURL!, mira.email, TEST_PASSWORD);
      expect((await elsewhere.get('/api/v1/auth/me')).status()).toBe(200);

      await page.goto((await resetLink(page, mira.email)).path);
      await expect(page.getByRole('heading', { level: 1, name: 'Set your password' })).toBeVisible();
      await expectAccessible();
      await choosePassword(page, NEW_PASSWORD);

      await expect(page.getByRole('heading', { level: 1, name: 'Your password is changed' })).toBeFocused();
      await expect(page).toHaveTitle(/^Your password is changed \| /);
      await expect(page.getByText('Your other sessions were signed out.')).toBeVisible();
      await expectAccessible();
      expect((await elsewhere.get('/api/v1/auth/me')).status()).toBe(401);
      await elsewhere.dispose();

      await page.getByRole('main').getByRole('link', { name: 'Sign in' }).click();
      // Let the clicked navigation finish: a goto now would abort the page's lazy chunk (a console error).
      await expect(page.getByRole('heading', { level: 1, name: 'Sign in' })).toBeVisible();
      await signInAs(page, mira.email, NEW_PASSWORD);
    },
  );

  test(
    'a used link no longer works and offers a new one',
    { tag: ['@US-06', '@AC-06.5', '@a11y'] },
    async ({ page, baseURL, expectAccessible }) => {
      const mira = await activeStaff(baseURL!, 'Mira Chen');
      const link = await resetLink(page, mira.email);
      await page.goto(link.path);
      await choosePassword(page, NEW_PASSWORD);
      await expect(page.getByRole('heading', { level: 1, name: 'Your password is changed' })).toBeVisible();

      await page.goto('about:blank');
      await page.goto(link.path);
      await expect(page.getByRole('heading', { level: 1, name: 'This link no longer works' })).toBeVisible();
      await expect(page).toHaveTitle(/^This link no longer works \| /);
      await expectAccessible();
      await page.getByRole('link', { name: 'Ask for a new link' }).click();
      await expect(page.getByRole('heading', { level: 1, name: 'Reset your password' })).toBeFocused();
    },
  );

  test(
    'a 14-character password is refused',
    { tag: ['@US-06', '@AC-06.6', '@a11y'] },
    async ({ page, baseURL, expectAccessible }) => {
      const mira = await activeStaff(baseURL!, 'Mira Chen');
      await page.goto((await resetLink(page, mira.email)).path);
      await choosePassword(page, 'glaze kiln 22!'); // 14 characters

      await expect(page.getByRole('alert')).toContainText('Use at least 15 characters');
      await expectAccessible();
      // Nothing was changed: the old password still signs in.
      const api = await signedInApi(baseURL!, mira.email, TEST_PASSWORD);
      await api.dispose();
    },
  );

  test.describe('after a lock', () => {
    test.use({ expectedHttpErrors: [423] });

    // AC-06.7 is accepted with a customer in 2a, so it is not tagged here; staff accounts stand in.
    test(
      'a password reset in another tab ends the lock: the first tab signs in at once',
      { tag: ['@US-06', '@a11y'] },
      async ({ page, context, baseURL, expectAccessible }) => {
        const mira = await activeStaff(baseURL!, 'Mira Chen');
        const anonymous = await playwrightRequest.newContext({ baseURL });
        try {
          for (let attempt = 0; attempt < 5; attempt++) {
            await post(anonymous, '/auth/login', { email: mira.email, password: 'wrong password here' }, 401);
          }
        } finally {
          await anonymous.dispose();
        }

        await page.goto('/sign-in');
        await page.getByLabel('Email address').fill(mira.email);
        await page.getByLabel('Password', { exact: true }).fill(TEST_PASSWORD);
        const submit = page.getByRole('button', { name: 'Sign in', exact: true });
        await submit.click();
        await expect(page.getByRole('alert')).toContainText('or reset your password to sign in sooner.');
        await expectAccessible();

        const other = await context.newPage();
        await other.goto((await resetLink(other, mira.email)).path);
        await choosePassword(other, NEW_PASSWORD);
        await expect(other.getByRole('heading', { level: 1, name: 'Your password is changed' })).toBeVisible();
        await other.close();

        await page.getByLabel('Password', { exact: true }).fill(NEW_PASSWORD);
        await submit.click();
        await expect(page.getByRole('heading', { level: 1, name: 'Overview' })).toBeVisible();
      },
    );
  });

  // Stubbed: a real link cannot be aged from the browser. The backend tests prove when a link expires.
  test(
    'an expired reset link says so and offers a new one',
    { tag: ['@US-06', '@AC-06.4', '@a11y'] },
    async ({ page, expectAccessible }) => {
      await page.route('**/api/v1/auth/link-checks', (route) =>
        route.fulfill({ json: { state: 'EXPIRED', purpose: 'RESET_PASSWORD' } }),
      );
      await page.goto(`/set-password#token=${'a'.repeat(43)}`);
      await expect(page.getByRole('heading', { level: 1, name: 'This link has expired' })).toBeVisible();
      await expect(page).toHaveTitle(/^This link has expired \| /);
      await expect(page.getByText('Reset links work for 60 minutes.')).toBeVisible();
      await expectAccessible();
      await page.getByRole('link', { name: 'Ask for a new link' }).click();
      await expect(page.getByRole('heading', { level: 1, name: 'Reset your password' })).toBeFocused();
    },
  );

  // OI-B3: long heading words at 320px with 200% text.
  test('headings stay inside a 320px window at 200% text', { tag: ['@a11y'] }, async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    for (const path of ['/forgot-password', '/set-password']) {
      await page.goto(path);
      await page.evaluate(() => (document.documentElement.style.fontSize = '200%'));
      const heading = page.getByRole('heading', { level: 1 });
      await expect(heading).toBeVisible();
      expect(await heading.evaluate((h) => h.scrollWidth - h.clientWidth)).toBeLessThanOrEqual(0);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(
        0,
      );
    }
  });
});
