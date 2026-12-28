import type { Browser, Page } from '@playwright/test';
import {
  activeStaff,
  adminApi,
  changeRole,
  createClass,
  farDate,
  post,
  uniqueName,
  uniqueTitle,
} from '../../support/api';
import { expect, signInAs, signInAsAdmin, test } from '../../fixtures';

const row = (page: Page, name: string) => page.getByRole('row').filter({ hasText: name });

/** The newest staff are not on page 1 for sure; names start with "Aaron" so that they usually are. */
async function openStaff(page: Page): Promise<void> {
  await page.goto('/office/staff');
  await expect(page.getByRole('table')).toBeVisible();
}

test.describe('US-04 a teacher with upcoming classes', () => {
  test.use({ expectedHttpErrors: [422] });

  test(
    'cannot be deactivated, and the reason counts the classes',
    { tag: ['@US-04', '@AC-04.3', '@a11y'] },
    async ({ page, baseURL, expectAccessible }) => {
      const teacher = await activeStaff(baseURL!, uniqueName('Booked'));
      await createClass(baseURL!, { title: uniqueTitle('Pinch pots'), date: farDate(), teacherId: teacher.id });
      await signInAsAdmin(page);
      await openStaff(page);

      await page.getByRole('button', { name: `Deactivate ${teacher.name}` }).click();
      const dialog = page.getByRole('dialog', { name: `Deactivate ${teacher.name}?` });
      await dialog.getByRole('button', { name: `Deactivate ${teacher.name}` }).click();
      await expect(dialog).toContainText(`${teacher.name} teaches 1 upcoming class. Reassign or cancel it first.`);
      await expectAccessible();
      await dialog.getByRole('button', { name: 'Close' }).click();
      await expect(row(page, teacher.name)).toContainText('Active');

      // AC-04.3, K7: the refusal leads to the classes.
      await page.getByRole('button', { name: `Deactivate ${teacher.name}` }).click();
      await dialog.getByRole('button', { name: `Deactivate ${teacher.name}` }).click();
      await dialog.getByRole('link', { name: 'See classes' }).click();
      await expect(page.getByRole('heading', { level: 1, name: 'Classes' })).toBeFocused();
      await expect(page.getByRole('dialog')).toHaveCount(0);
      // Only that teacher's classes (change proposal 2, D2).
      await expect(page).toHaveURL(new RegExp(`teacher=${teacher.id}$`));
      await expect(page.getByLabel('Teacher', { exact: true })).toHaveValue(teacher.id);
    },
  );
});

/**
 * OI-B11: an admin's page (and open dialog) after another admin has taken their access away, in two browser
 * contexts. The server's refusal is what protects the data; the page must then say so and stop offering the actions.
 */
test.describe('access removed while the page is open', () => {
  test.use({ expectedHttpErrors: [403] });

  async function secondAdmin(browser: Browser, baseURL: string) {
    const admin = await activeStaff(baseURL, uniqueName('Second', 'Zed'), 'ADMIN');
    const context = await browser.newContext({ baseURL });
    const page = await context.newPage();
    await signInAs(page, admin.email);
    await openStaff(page);
    return { admin, context, page };
  }

  test(
    'an open invite dialog closes and the access-refused page says why',
    { tag: ['@US-03', '@AC-03.6', '@a11y'] },
    async ({ browser, baseURL, expectAccessible }) => {
      const { admin, context, page } = await secondAdmin(browser, baseURL!);
      await page.getByRole('button', { name: 'Invite a staff member' }).first().click();
      const dialog = page.getByRole('dialog', { name: 'Invite a staff member' });
      await dialog.getByLabel('Name').fill('Jo Park');
      await dialog.getByLabel('Email address').fill(`jo-${admin.id}@example.com`);

      await changeRole(baseURL!, admin.id, 'TEACHER');
      await dialog.getByRole('button', { name: 'Send invitation' }).click();

      await expect(dialog).toBeHidden();
      await expect(page.getByRole('heading', { level: 1, name: 'You don’t have access to this page' })).toBeVisible();
      await expect(page.getByRole('table')).toHaveCount(0);
      await expectAccessible(page);
      await context.close();
    },
  );

  test(
    'a stale staff page of a deactivated admin signs them out',
    { tag: ['@US-04', '@AC-04.1'] },
    async ({ browser, baseURL }) => {
      const other = await activeStaff(baseURL!, uniqueName('Bystander'));
      const { admin, context, page } = await secondAdmin(browser, baseURL!);
      const api = await adminApi(baseURL!);
      await post(api, `/admin/staff-accounts/${admin.id}/deactivate`, {}, 200);
      await api.dispose();

      await page.getByRole('button', { name: `Deactivate ${other.name}` }).click();
      await page
        .getByRole('dialog')
        .getByRole('button', { name: `Deactivate ${other.name}` })
        .click();

      await expect(page.getByRole('heading', { level: 1, name: 'You’ve been signed out' })).toBeVisible();
      await expect(page.getByRole('dialog')).toHaveCount(0);
      await context.close();
    },
  );
});
