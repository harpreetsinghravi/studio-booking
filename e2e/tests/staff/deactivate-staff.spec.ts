import { activeStaff, adminApi, post, signedInApi, TEST_PASSWORD, uniqueName } from '../../support/api';
import { expect, signInAs, signInAsAdmin, test } from '../../fixtures';
import { request as playwrightRequest, type Page } from '@playwright/test';

// US-04. AC-04.3 (teaches an upcoming class) is tested in 1a, when classes exist.

const row = (page: Page, name: string) => page.getByRole('row').filter({ hasText: name });

async function openStaff(page: Page): Promise<void> {
  await signInAsAdmin(page);
  await page.goto('/office/staff');
  await expect(page.getByRole('table')).toBeVisible();
}

test.describe('US-04 deactivate a staff account', () => {
  test.use({ expectedHttpErrors: [403, 422] });

  test(
    'deactivating ends the session, stops sign-in and erases the email address',
    { tag: ['@US-04', '@AC-04.1', '@AC-04.2', '@a11y'] },
    async ({ page, baseURL, expectAccessible }) => {
      const mira = await activeStaff(baseURL!, uniqueName('Leaver'));
      const elsewhere = await signedInApi(baseURL!, mira.email, TEST_PASSWORD);
      await openStaff(page);

      const trigger = page.getByRole('button', { name: `Deactivate ${mira.name}` });
      await trigger.click();
      const dialog = page.getByRole('dialog', { name: `Deactivate ${mira.name}?` });
      await expect(dialog).toContainText('Their email address and password are erased.');
      await expect(dialog.getByRole('button', { name: 'Keep account' })).toBeFocused();
      await expectAccessible();

      // Keeping the account changes nothing and gives focus back.
      await dialog.getByRole('button', { name: 'Keep account' }).click();
      await expect(dialog).toBeHidden();
      await expect(trigger).toBeFocused();

      await trigger.click();
      await dialog.getByRole('button', { name: `Deactivate ${mira.name}` }).click();
      await expect(dialog).toBeHidden();
      await expect(page.getByText(`${mira.name}’s account is deactivated.`)).toBeVisible();
      await expect(row(page, mira.name)).toContainText('Deactivated');
      await expect(row(page, mira.name)).not.toContainText(mira.email);
      await expect(row(page, mira.name).getByRole('button')).toHaveCount(0);
      await expect(page.getByRole('table')).toBeFocused();
      await expectAccessible();

      expect((await elsewhere.get('/api/v1/auth/me')).status()).toBe(401);
      await elsewhere.dispose();
      const anonymous = await playwrightRequest.newContext({ baseURL: baseURL! });
      await post(anonymous, '/auth/login', { email: mira.email, password: TEST_PASSWORD }, 401);
      await anonymous.dispose();

      // AC-04.2: the stored account holds no email address, and the API never carries a password.
      const api = await adminApi(baseURL!);
      const stored = await (await api.get(`/api/v1/admin/staff-accounts/${mira.id}`)).json();
      expect(stored).toMatchObject({ name: mira.name, email: null, status: 'DEACTIVATED' });
      expect(Object.keys(stored).join()).not.toMatch(/password/i);
      await api.dispose();
    },
  );

  // Other tests add admins to the shared stack, so "the only admin" cannot be arranged here; refusing your own
  // account does not depend on it. The only-admin rule itself is a backend test.
  test(
    'your own account cannot be deactivated',
    { tag: ['@US-04', '@AC-04.4', '@a11y'] },
    async ({ page, baseURL, expectAccessible }) => {
      await openStaff(page);
      const mine = page.getByRole('row').filter({ hasText: '(you)' });
      await expect(mine.getByRole('button', { name: /^Change role for / })).toBeVisible();
      await expect(mine.getByRole('button', { name: /^Deactivate / })).toHaveCount(0);
      await expectAccessible();

      const api = await adminApi(baseURL!);
      const me = await (await api.get('/api/v1/auth/me')).json();
      const refused = await post(api, `/admin/staff-accounts/${me.id}/deactivate`, {}, 422);
      expect((await refused.json()).type).toMatch(/self-deactivation|last-admin/);
      await api.dispose();
    },
  );

  test('a teacher cannot deactivate anyone', { tag: ['@US-04', '@AC-04.5'] }, async ({ page, baseURL }) => {
    const mira = await activeStaff(baseURL!, 'Mira Chen');
    await signInAs(page, mira.email);
    await page.goto('/office/staff');
    await expect(page.getByRole('heading', { level: 1, name: 'You don’t have access to this page' })).toBeVisible();
    await expect(page.getByRole('button', { name: /^Deactivate / })).toHaveCount(0);

    const admins = await adminApi(baseURL!);
    const admin = await (await admins.get('/api/v1/auth/me')).json();
    await admins.dispose();
    const api = await signedInApi(baseURL!, mira.email, TEST_PASSWORD);
    await post(api, `/admin/staff-accounts/${admin.id}/deactivate`, {}, 403);
    await api.dispose();
  });
});
