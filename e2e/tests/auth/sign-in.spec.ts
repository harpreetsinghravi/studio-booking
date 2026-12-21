import { expect, test } from '../../fixtures';

test.describe('Sign in', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/login');
    await expect(page.getByRole('heading', { level: 1, name: 'Sign in' })).toBeVisible();
  });

  test('sign-in page is accessible', { tag: ['@smoke', '@a11y'] }, async ({ expectAccessible }) => {
    await expectAccessible();
  });

  test(
    'empty submit shows an error summary and field errors',
    { tag: ['@a11y'] },
    async ({ page, expectAccessible }) => {
      await page.getByRole('button', { name: 'Sign in' }).click();

      const summary = page.getByRole('alert').filter({ hasText: 'There is a problem' });
      await expect(summary).toBeFocused();
      await expect(summary.getByRole('link', { name: 'Enter your email address' })).toBeVisible();
      await expect(page).toHaveTitle(/^Error: /);
      await expectAccessible();

      await summary.getByRole('link', { name: 'Enter your email address' }).click();
      await expect(page.getByLabel('Email address')).toBeFocused();
    },
  );

  test('wrong credentials show a generic message', async ({ page }) => {
    await page.getByLabel('Email address').fill('nobody@example.com');
    await page.getByLabel('Password', { exact: true }).fill('not the password');
    await page.getByRole('button', { name: 'Sign in' }).click();

    await expect(page.getByRole('alert')).toContainText('Email or password is incorrect');
    await expect(page).toHaveURL(/\/login/);
  });

  test('admin signs in, reaches home and signs out', { tag: ['@smoke'] }, async ({ page }) => {
    await page.getByLabel('Email address').fill(process.env['E2E_ADMIN_EMAIL'] ?? '');
    await page.getByLabel('Password', { exact: true }).fill(process.env['E2E_ADMIN_PASSWORD'] ?? '');
    await page.getByRole('button', { name: 'Sign in' }).click();

    await expect(page).toHaveURL(/\/home$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Home' })).toBeVisible();

    await page.getByRole('button', { name: /Administrator/ }).click();
    await page.getByRole('menuitem', { name: 'Sign out' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Sign in' })).toBeVisible();
  });

  test('protected pages send signed-out users to sign in and back', async ({ page }) => {
    await page.goto('/admin/users');
    await expect(page).toHaveURL(/\/login\?returnUrl=%2Fadmin%2Fusers/);
  });
});
