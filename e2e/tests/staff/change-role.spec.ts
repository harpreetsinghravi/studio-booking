import { activeStaff, changeRole, signedInApi, TEST_PASSWORD, uniqueName } from '../../support/api';
import { expect, ownStaffRow, signInAs, signInAsAdmin, test } from '../../fixtures';
import type { Page } from '@playwright/test';

async function openRoleDialog(page: Page, name: string) {
  await page.getByRole('button', { name: `Change role for ${name}` }).click();
  return page.getByRole('dialog', { name: `Change role for ${name}` });
}

async function openStaff(page: Page): Promise<void> {
  await page.goto('/office/staff');
  await expect(page.getByRole('heading', { level: 1, name: 'Staff accounts' })).toBeVisible();
}

test.describe('US-05 change a staff role', () => {
  test.use({ expectedHttpErrors: [403, 412, 422] });

  test(
    'a teacher made admin can open the staff list on her next request',
    { tag: ['@US-05', '@AC-05.1', '@a11y'] },
    async ({ page, browser, baseURL, expectAccessible }) => {
      const mira = await activeStaff(baseURL!, uniqueName('Promoted'));
      const hers = await browser.newContext({ baseURL: baseURL! });
      const herPage = await hers.newPage();
      await signInAs(herPage, mira.email);

      await signInAsAdmin(page);
      await openStaff(page);
      const dialog = await openRoleDialog(page, mira.name);
      await expect(dialog.getByRole('radio', { name: 'Teacher' })).toBeFocused();
      await dialog.getByRole('radio', { name: 'Admin' }).check();
      await expect(dialog).toContainText(`${mira.name} will be able to manage staff accounts`);
      await expectAccessible();
      await dialog.getByRole('button', { name: 'Save role' }).click();

      await expect(dialog).toBeHidden();
      await expect(page.getByText(`${mira.name} is now an admin.`)).toBeVisible();
      await expect(page.getByRole('row').filter({ hasText: mira.name })).toContainText('Admin');
      await expect(page.getByRole('button', { name: `Change role for ${mira.name}` })).toBeFocused();

      await herPage.goto('/office/staff');
      await expect(herPage.getByRole('heading', { level: 1, name: 'Staff accounts' })).toBeVisible();
      await expect(herPage.getByRole('table')).toBeVisible();
      await hers.close();
    },
  );

  test(
    'the focus stays with the person when the list comes back in another order',
    { tag: ['@US-05', '@a11y'] },
    async ({ page, baseURL }) => {
      const mira = await activeStaff(baseURL!, uniqueName('Moved'));
      await signInAsAdmin(page);
      let reversed = false;
      await page.route('**/api/v1/admin/staff-accounts?**', async (route) => {
        const response = await route.fetch();
        const body = (await response.json()) as { content: { name: string }[] };
        // Hers is the last row, then the first: a row that goes up is the one that is moved in the document.
        body.content.sort((a, b) => Number(a.name === mira.name) - Number(b.name === mira.name));
        if (reversed) body.content.reverse();
        await route.fulfill({ response, json: body });
      });
      await openStaff(page);
      const dialog = await openRoleDialog(page, mira.name);
      await dialog.getByRole('radio', { name: 'Admin' }).check();
      reversed = true;
      await dialog.getByRole('button', { name: 'Save role' }).click();
      const row = page.getByRole('row').filter({ hasText: mira.name });
      await expect(row).toContainText('Admin');
      await expect(page.getByRole('row').nth(1)).toContainText(mira.name);
      await expect(page.getByRole('button', { name: `Change role for ${mira.name}` })).toBeFocused();
    },
  );

  // Stubbed: other tests add admins to the shared stack, and if this admin were not the only one the change would
  // succeed and break every later test. The server rule is a backend test.
  test(
    'the only admin is told why their role cannot be removed',
    { tag: ['@US-05', '@AC-05.2', '@a11y'] },
    async ({ page, expectAccessible }) => {
      let attempts = 0;
      await page.route('**/api/v1/admin/staff-accounts/*/role', (route) => {
        attempts++;
        return route.fulfill({
          status: 422,
          contentType: 'application/problem+json',
          body: JSON.stringify({ type: 'https://example.test/problems/last-admin', title: 'x', status: 422 }),
        });
      });
      await signInAsAdmin(page);
      await openStaff(page);
      const mine = await ownStaffRow(page);
      const trigger = mine.getByRole('button', { name: /^Change role/ });
      const dialog = page.getByRole('dialog', { name: /^Change role for / });

      // Refused: the reason and "Close" only. Reopening allows a new attempt, refused in the same words.
      for (const expected of [1, 2]) {
        await trigger.click();
        await expect(dialog.getByRole('radio', { name: 'Admin' })).toBeChecked();
        await dialog.getByRole('radio', { name: 'Teacher' }).check();
        await dialog.getByRole('button', { name: 'Save role' }).click();
        await expect.poll(() => attempts).toBe(expected);
        await expect(dialog.getByRole('alert')).toContainText(
          'You’re the only admin. Make someone else an admin first.',
        );
        await expect(dialog.getByRole('button', { name: 'Save role' })).toHaveCount(0);
        await expect(dialog.getByRole('radio')).toHaveCount(0);
        await expectAccessible();
        await dialog.getByRole('button', { name: 'Close' }).click();
        await expect(dialog).toBeHidden();
        await expect(mine).toContainText('Admin');
        await expect(trigger).toBeFocused();
      }
    },
  );

  test(
    'an admin who removes their own admin role lands on the class list',
    { tag: ['@US-05', '@a11y'] },
    async ({ page, baseURL, expectAccessible }) => {
      const second = await activeStaff(baseURL!, uniqueName('Stepdown'), 'ADMIN');
      await signInAs(page, second.email);
      await openStaff(page);
      const dialog = await openRoleDialog(page, second.name);
      await dialog.getByRole('radio', { name: 'Teacher' }).check();
      await expect(dialog).toContainText('you will leave this page');
      await dialog.getByRole('button', { name: 'Save role' }).click();

      await expect(page.getByRole('heading', { level: 1, name: 'Classes' })).toBeFocused();
      await expect(page).toHaveURL(/\/office\/classes$/);
      await expect(page.getByText('You’re now a teacher.')).toBeVisible();
      await expect(page.getByRole('link', { name: 'Staff accounts' })).toHaveCount(0);
      await expectAccessible();
    },
  );

  test(
    'a change based on an old version is not saved, and the current role is shown',
    { tag: ['@US-05', '@a11y'] },
    async ({ page, baseURL, expectAccessible }) => {
      const mira = await activeStaff(baseURL!, uniqueName('Stale'));
      await signInAsAdmin(page);
      await openStaff(page);
      const dialog = await openRoleDialog(page, mira.name);
      await expect(dialog.getByRole('radio', { name: 'Teacher' })).toBeChecked();
      await changeRole(baseURL!, mira.id, 'ADMIN');

      await dialog.getByRole('radio', { name: 'Admin' }).check();
      await dialog.getByRole('button', { name: 'Save role' }).click();
      await expect(dialog.getByRole('alert')).toContainText('was changed by someone else. Nothing was saved.');
      await expect(dialog.getByRole('radio', { name: 'Admin' })).toBeChecked();
      await expectAccessible();
    },
  );

  test('a teacher cannot change their own role', { tag: ['@US-05', '@AC-05.3'] }, async ({ page, baseURL }) => {
    const mira = await activeStaff(baseURL!, 'Mira Chen');
    await signInAs(page, mira.email);
    await page.goto('/office/staff');
    await expect(page.getByRole('heading', { level: 1, name: 'You don’t have access to this page' })).toBeVisible();
    await expect(page.getByRole('button', { name: /^Change role/ })).toHaveCount(0);

    const api = await signedInApi(baseURL!, mira.email, TEST_PASSWORD);
    await api.get('/api/v1/auth/csrf');
    const xsrf = (await api.storageState()).cookies.find((c) => c.name === 'XSRF-TOKEN')?.value ?? '';
    const response = await api.put(`/api/v1/admin/staff-accounts/${mira.id}/role`, {
      headers: { 'X-XSRF-TOKEN': xsrf, 'If-Match': '"0"' },
      data: { role: 'ADMIN' },
    });
    expect(response.status()).toBe(403);
    await api.dispose();
  });
});
