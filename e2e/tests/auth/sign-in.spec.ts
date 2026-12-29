import { anonymousApi, activeStaff, post, TEST_PASSWORD } from '../../support/api';
import { expect, isHandset, signInAs, signInAsAdmin, test } from '../../fixtures';

test.describe('US-02 sign in and out', () => {
  test('sign-in page is accessible', { tag: ['@smoke', '@a11y'] }, async ({ page, expectAccessible }) => {
    await page.goto('/sign-in');
    await expect(page.getByRole('heading', { level: 1, name: 'Sign in' })).toBeVisible();
    await expect(page).toHaveTitle(/^Sign in \| .+/);
    await expectAccessible();
  });

  test(
    'empty submit shows an error summary and field errors',
    { tag: ['@a11y'] },
    async ({ page, expectAccessible }) => {
      await page.goto('/sign-in');
      await page.getByRole('button', { name: 'Sign in', exact: true }).click();

      const summary = page.getByRole('alert').filter({ hasText: 'There is a problem' });
      await expect(summary).toBeFocused();
      await expect(summary.getByRole('link', { name: 'Enter your email address' })).toBeVisible();
      await expect(page).toHaveTitle(/^Error: /);
      await expectAccessible();

      await summary.getByRole('link', { name: 'Enter your email address' }).click();
      await expect(page.getByLabel('Email address')).toBeFocused();
    },
  );

  test(
    'a wrong password shows the generic message and stays signed out',
    { tag: ['@US-02', '@AC-02.2', '@a11y'] },
    async ({ page, request, baseURL, expectAccessible }) => {
      const mira = await activeStaff(baseURL!, 'Mira Chen');
      await page.goto('/sign-in');
      await page.getByLabel('Email address').fill(mira.email);
      await page.getByLabel('Password', { exact: true }).fill('not the right password');
      await page.getByRole('button', { name: 'Sign in', exact: true }).click();

      await expect(page.getByRole('alert')).toContainText('Email or password is incorrect');
      await expect(page).toHaveURL(/\/sign-in/);
      await expectAccessible();
      expect((await request.get('/api/v1/auth/me')).status()).toBe(401);
    },
  );

  test(
    'an unknown address gets the same message as a wrong password',
    { tag: ['@US-02', '@AC-02.2'] },
    async ({ page }) => {
      await page.goto('/sign-in');
      await page.getByLabel('Email address').fill('nobody-at-all@example.com');
      await page.getByLabel('Password', { exact: true }).fill('not the right password');
      await page.getByRole('button', { name: 'Sign in', exact: true }).click();
      await expect(page.getByRole('alert')).toContainText('Email or password is incorrect');
    },
  );

  test.describe('lock-out', () => {
    test.use({ expectedHttpErrors: [423] });

    test(
      'five failures lock the address and say when to try again, in studio time',
      { tag: ['@US-02', '@AC-02.3', '@a11y'] },
      async ({ page, baseURL, expectAccessible }) => {
        const mira = await activeStaff(baseURL!, 'Mira Chen');
        const anonymous = await anonymousApi(baseURL!);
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
        await page.getByRole('button', { name: 'Sign in', exact: true }).click();

        // The browser runs in UTC (playwright.config.ts); the time shown is the studio's (EST or EDT).
        await expect(page.getByRole('alert')).toContainText(
          /Too many failed attempts\. Try again after \d{1,2}:\d{2} (AM|PM) E[SD]T, or reset your password to sign in sooner\./,
        );
        // The server decides: the lock may have been ended meanwhile, so the button stays usable.
        const submit = page.getByRole('button', { name: 'Sign in', exact: true });
        await expect(submit).toBeEnabled();
        await expectAccessible();
        const again = page.waitForResponse('**/api/v1/auth/login');
        await submit.click();
        expect((await again).status()).toBe(423);
        await expect(page.getByRole('alert')).toBeFocused();

        await page.getByRole('link', { name: 'reset your password' }).click();
        await expect(page.getByRole('heading', { level: 1, name: 'Reset your password' })).toBeFocused();
      },
    );
  });

  test(
    'a visitor who asks for a back-office page is asked to sign in, and returns to it',
    { tag: ['@US-02', '@AC-02.6'] },
    async ({ page }) => {
      await page.goto('/office/staff');
      await expect(page).toHaveURL(/\/sign-in\?return=%2Foffice%2Fstaff/);
      await expect(page.getByText('Sign in to continue.')).toBeVisible();

      await page.getByLabel('Email address').fill(process.env['E2E_ADMIN_EMAIL'] ?? '');
      await page.getByLabel('Password', { exact: true }).fill(process.env['E2E_ADMIN_PASSWORD'] ?? '');
      await page.getByRole('button', { name: 'Sign in', exact: true }).click();
      await expect(page).toHaveURL(/\/office\/staff$/);
      await expect(page.getByRole('heading', { level: 1, name: 'Staff accounts' })).toBeVisible();
    },
  );

  test('a return path that leaves the site is ignored', async ({ page }) => {
    await page.goto('/sign-in?return=//evil.example/office');
    await page.getByLabel('Email address').fill(process.env['E2E_ADMIN_EMAIL'] ?? '');
    await page.getByLabel('Password', { exact: true }).fill(process.env['E2E_ADMIN_PASSWORD'] ?? '');
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await expect(page).toHaveURL(/\/office\/classes$/);
  });

  test(
    'signing out ends the session, and a back-office page then asks to sign in',
    { tag: ['@smoke', '@US-02', '@AC-02.4'] },
    async ({ page, baseURL }) => {
      const mira = await activeStaff(baseURL!, 'Mira Chen');
      await signInAs(page, mira.email);
      if (isHandset(page)) {
        // On a handset the name and a second Sign out are in the drawer (DI-04).
        await page.getByRole('button', { name: 'Menu' }).click();
        const drawer = page.locator('#office-nav');
        await expect(drawer.getByText('Mira Chen, Teacher')).toBeVisible();
        await drawer.getByRole('button', { name: 'Sign out' }).click();
      } else {
        await expect(page.getByRole('banner').getByText('Mira Chen, Teacher')).toBeVisible();
        await page.getByRole('banner').getByRole('button', { name: 'Sign out' }).click();
      }
      await expect(page.getByRole('heading', { level: 1, name: 'Sign in' })).toBeVisible();
      await expect(page.getByRole('main')).toContainText('You’ve been signed out.');

      await page.goto('/office');
      await expect(page).toHaveURL(/\/sign-in\?return=%2Foffice/);
      await expect(page.getByText('Sign in to continue.')).toBeVisible();
      expect((await page.request.get('/api/v1/auth/me')).status()).toBe(401);
    },
  );

  test('a signed-in staff member who opens sign-in is sent to the back office', async ({ page }) => {
    await signInAsAdmin(page);
    await page.goto('/sign-in');
    await expect(page).toHaveURL(/\/office\/classes$/);
  });
});
