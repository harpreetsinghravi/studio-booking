import { ADMIN_STATE, expect, test, uniqueEmail } from '../../fixtures';

test.use({ storageState: ADMIN_STATE });

test.describe('User administration', () => {
  test('user list is accessible', { tag: ['@smoke', '@a11y'] }, async ({ page, expectAccessible }) => {
    await page.goto('/admin/users');
    await expect(page.getByRole('heading', { level: 1, name: 'Users' })).toBeVisible();
    await expect(page.getByRole('table', { name: 'Users' })).toBeVisible();
    await expectAccessible();
  });

  test('admin adds a user who then appears in the list', { tag: ['@smoke'] }, async ({ page }) => {
    const email = uniqueEmail('grace');
    await page.goto('/admin/users');
    await page.getByRole('link', { name: 'Add user' }).first().click();
    await expect(page.getByRole('heading', { level: 1, name: 'Add user' })).toBeVisible();

    await page.getByLabel('Email address').fill(email);
    await page.getByLabel('Display name').fill('Grace Hopper');
    await page.getByLabel('Initial password').fill('a long initial passphrase');
    await page.getByRole('button', { name: 'Add user' }).click();

    await expect(page).toHaveURL(/\/admin\/users$/);
    await expect(page.getByText('Grace Hopper added')).toBeVisible();

    await page.getByLabel('Search name or email').fill(email);
    await page.getByLabel('Search name or email').press('Enter');
    await expect(page.getByRole('link', { name: 'Grace Hopper' }).first()).toBeVisible();
  });

  test('validation errors are announced and accessible', { tag: ['@a11y'] }, async ({ page, expectAccessible }) => {
    await page.goto('/admin/users/new');
    await expect(page.getByRole('heading', { level: 1, name: 'Add user' })).toBeVisible();
    await expectAccessible();

    await page.getByLabel('Email address').fill('not-an-email');
    await page.getByRole('button', { name: 'Add user' }).click();

    const summary = page.getByRole('alert').filter({ hasText: 'There is a problem' });
    await expect(summary).toBeFocused();
    await expect(summary).toContainText('Enter a display name');
    await expectAccessible();
  });

  test('admin edits a user', async ({ page }) => {
    const email = uniqueEmail('edit');
    await page.goto('/admin/users/new');
    await page.getByLabel('Email address').fill(email);
    await page.getByLabel('Display name').fill('Before Edit');
    await page.getByLabel('Initial password').fill('a long initial passphrase');
    await page.getByRole('button', { name: 'Add user' }).click();
    await expect(page).toHaveURL(/\/admin\/users$/);

    await page.getByLabel('Search name or email').fill(email);
    await page.getByLabel('Search name or email').press('Enter');
    await page.getByRole('link', { name: 'Before Edit' }).first().click();
    await expect(page.getByRole('heading', { level: 1, name: 'Edit Before Edit' })).toBeVisible();

    await page.getByLabel('Display name').fill('After Edit');
    await page.getByRole('button', { name: 'Save changes' }).click();
    await expect(page.getByText('Changes to After Edit saved')).toBeVisible();
  });
});
