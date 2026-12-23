import { expect, isHandset, signInAsAdmin, test, uniqueEmail } from '../../fixtures';
import { linkIn, newestMailTo } from '../../support/mailpit';

test.describe('US-03 invite staff', () => {
  test.use({ expectedHttpErrors: [400, 409] });

  test.beforeEach(async ({ page }) => {
    await signInAsAdmin(page);
    await page.goto('/office/staff');
    await expect(page.getByRole('heading', { level: 1, name: 'Staff accounts' })).toBeVisible();
  });

  test('the staff list is accessible', { tag: ['@smoke', '@a11y'] }, async ({ page, expectAccessible }) => {
    await expect(page).toHaveTitle(/^Staff accounts \| .+ back office$/);
    if (isHandset(page)) {
      await expect(page.getByRole('list', { name: 'Staff accounts' })).toBeVisible();
      await expect(page.getByRole('table')).toHaveCount(0);
    } else {
      await expect(page.getByRole('table')).toBeVisible();
    }
    await expectAccessible();
  });

  test(
    'an invitation adds an Invited account to the list and emails a 72-hour link',
    { tag: ['@US-03', '@AC-03.1', '@a11y'] },
    async ({ page, expectAccessible }) => {
      const email = uniqueEmail('mira');
      await page.getByRole('button', { name: 'Invite a staff member' }).first().click();

      const dialog = page.getByRole('dialog', { name: 'Invite a staff member' });
      await expect(dialog.getByLabel('Name')).toBeFocused();
      await expectAccessible();

      // A name that sorts first, so the new row is on page 1 of the name-sorted list however many accounts exist.
      await dialog.getByLabel('Name').fill('Aaron Brooks');
      await dialog.getByLabel('Email address').fill(email);
      await expect(dialog.getByRole('radio', { name: 'Teacher' })).toBeChecked();
      await dialog.getByRole('button', { name: 'Send invitation' }).click();

      await expect(dialog).toBeHidden();
      await expect(page.getByText(`Invitation sent to ${email}. The link works for 72 hours.`)).toBeVisible();
      const row = page.getByRole('row').filter({ hasText: email });
      await expect(row).toContainText('Aaron Brooks');
      await expect(row).toContainText('Teacher');
      await expect(row).toContainText('Invited');
      await expectAccessible();

      const mail = await newestMailTo(email);
      expect(mail.text).toContain('72 hours');
      expect(linkIn(mail).path).toMatch(/^\/set-password#token=/);
    },
  );

  test(
    'an email address already in use is refused, whatever the letter case',
    { tag: ['@US-03', '@AC-03.4', '@a11y'] },
    async ({ page, expectAccessible }) => {
      await page.getByRole('button', { name: 'Invite a staff member' }).first().click();
      const dialog = page.getByRole('dialog', { name: 'Invite a staff member' });
      await dialog.getByLabel('Name').fill('Someone Else');
      await dialog.getByLabel('Email address').fill((process.env['E2E_ADMIN_EMAIL'] ?? '').toUpperCase());
      await dialog.getByRole('button', { name: 'Send invitation' }).click();

      await expect(dialog.getByRole('alert')).toContainText('This email address is already in use');
      await expect(dialog.getByLabel('Name')).toHaveValue('Someone Else');
      await expect(dialog).toBeVisible();
      await expectAccessible();
    },
  );

  test(
    'an empty name and "mira@" save nothing and each field shows its error',
    { tag: ['@US-03', '@AC-03.5', '@a11y'] },
    async ({ page, expectAccessible }) => {
      await page.getByRole('button', { name: 'Invite a staff member' }).first().click();
      const dialog = page.getByRole('dialog', { name: 'Invite a staff member' });
      await dialog.getByLabel('Email address').fill('mira@');
      await dialog.getByRole('button', { name: 'Send invitation' }).click();

      const summary = dialog.getByRole('alert').filter({ hasText: 'There is a problem' });
      await expect(summary).toBeFocused();
      await expect(summary).toContainText('Enter a name');
      await expect(summary).toContainText('Enter an email address like name@example.com');
      // Material leaves aria-invalid off an empty required field; the error text is its accessible description.
      await expect(dialog.getByLabel('Name')).toHaveAccessibleDescription('Error: Enter a name');
      await expect(dialog.getByLabel('Email address')).toHaveAttribute('aria-invalid', 'true');
      await expectAccessible();

      await summary.getByRole('link', { name: 'Enter a name' }).click();
      await expect(dialog.getByLabel('Name')).toBeFocused();
      await dialog.getByRole('button', { name: 'Cancel' }).click();
      await expect(dialog).toBeHidden();
      await expect(page.getByRole('button', { name: 'Invite a staff member' }).first()).toBeFocused();
    },
  );

  test(
    'an address without a dot in its domain is refused before anything is sent',
    { tag: ['@US-03', '@AC-03.5', '@a11y'] },
    async ({ page, expectAccessible }) => {
      let invitations = 0;
      page.on('request', (request) => {
        if (request.method() === 'POST' && request.url().endsWith('/api/v1/admin/staff-accounts')) invitations++;
      });
      await page.getByRole('button', { name: 'Invite a staff member' }).first().click();
      const dialog = page.getByRole('dialog', { name: 'Invite a staff member' });
      await dialog.getByLabel('Name').fill('Someone Else');
      await dialog.getByLabel('Email address').fill('x@localhost');
      await dialog.getByRole('button', { name: 'Send invitation' }).click();

      const summary = dialog.getByRole('alert').filter({ hasText: 'There is a problem' });
      await expect(summary).toBeFocused();
      await expect(summary).toContainText('Enter an email address like name@example.com');
      await expect(dialog.getByLabel('Email address')).toHaveAttribute('aria-invalid', 'true');
      await expectAccessible();
      expect(invitations).toBe(0);
    },
  );
});
