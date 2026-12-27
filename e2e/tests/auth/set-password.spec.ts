import { inviteStaff, TEST_PASSWORD } from '../../support/api';
import { linkIn, newestMailTo } from '../../support/mailpit';
import { expect, signInAs, test } from '../../fixtures';

const NEW_PASSWORD = 'kiln shelf cobalt glaze 41';

test.describe('US-03 set a password from an invitation link', () => {
  test.use({ expectedHttpErrors: [400, 422] });

  test(
    'a teacher sets a password from the emailed link and can then sign in',
    { tag: ['@US-03', '@AC-03.2', '@a11y'] },
    async ({ page, baseURL, expectAccessible }) => {
      const mira = await inviteStaff(baseURL!, { name: 'Mira Chen' });
      const link = linkIn(await newestMailTo(mira.email));
      expect(link.path).toMatch(/^\/set-password#token=/);

      await page.goto(link.path);
      await expect(page.getByRole('heading', { level: 1, name: 'Set your password' })).toBeVisible();
      await expect(page.getByText('Welcome. Choose a password to finish setting up your account.')).toBeVisible();
      // Staff links get the plain header: the studio name only, no navigation (SCR-07).
      await expect(page.getByRole('banner').getByRole('navigation')).toHaveCount(0);
      await expectAccessible();

      await page.getByLabel('New password').fill(NEW_PASSWORD);
      await page.getByLabel('Confirm password').fill(NEW_PASSWORD);
      await page.getByRole('button', { name: 'Set password' }).click();
      await expect(page.getByRole('heading', { level: 1, name: 'Your account is ready' })).toBeFocused();
      await expectAccessible();

      await page.getByRole('link', { name: 'Sign in' }).click();
      // Let the clicked navigation finish: a goto now would abort the page's lazy chunk (a console error).
      await expect(page.getByRole('heading', { level: 1, name: 'Sign in' })).toBeVisible();
      await signInAs(page, mira.email, NEW_PASSWORD);
      await expect(page.getByRole('banner').getByText('Mira Chen, Teacher')).toBeVisible();
    },
  );

  test(
    'a common password is refused',
    { tag: ['@US-03', '@AC-03.3', '@a11y'] },
    async ({ page, baseURL, expectAccessible }) => {
      const mira = await inviteStaff(baseURL!, { name: 'Mira Chen' });
      await page.goto(linkIn(await newestMailTo(mira.email)).path);
      await page.getByLabel('New password').fill('password1234567');
      await page.getByLabel('Confirm password').fill('password1234567');
      await page.getByRole('button', { name: 'Set password' }).click();

      const summary = page.getByRole('alert').filter({ hasText: 'There is a problem' });
      await expect(summary).toContainText('That password is too common. Try a few unrelated words.');
      await expect(page.getByRole('heading', { level: 1, name: 'Set your password' })).toBeVisible();
      await expectAccessible();

      // Nothing was changed: the account is still Invited and the link still works with a good password.
      await page.getByLabel('New password').fill(NEW_PASSWORD);
      await page.getByLabel('Confirm password').fill(NEW_PASSWORD);
      await page.getByRole('button', { name: 'Set password' }).click();
      await expect(page.getByRole('heading', { level: 1, name: 'Your account is ready' })).toBeVisible();
    },
  );

  test('short and mismatching passwords are refused before anything is sent', async ({ page, baseURL }) => {
    const mira = await inviteStaff(baseURL!, { name: 'Mira Chen' });
    await page.goto(linkIn(await newestMailTo(mira.email)).path);
    await page.getByLabel('New password').fill('too short');
    await page.getByLabel('Confirm password').fill('different');
    await page.getByRole('button', { name: 'Set password' }).click();
    const summary = page.getByRole('alert').filter({ hasText: 'There is a problem' });
    await expect(summary).toContainText('Use at least 15 characters');
    await expect(summary).toContainText('The passwords don’t match');
  });

  test('a used link says it can only be used once', async ({ page, baseURL }) => {
    const mira = await inviteStaff(baseURL!, { name: 'Mira Chen' });
    const link = linkIn(await newestMailTo(mira.email));
    await page.goto(link.path);
    await page.getByLabel('New password').fill(TEST_PASSWORD);
    await page.getByLabel('Confirm password').fill(TEST_PASSWORD);
    await page.getByRole('button', { name: 'Set password' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Your account is ready' })).toBeVisible();

    await page.goto('about:blank');
    await page.goto(link.path);
    await expect(page.getByRole('heading', { level: 1, name: 'This link no longer works' })).toBeVisible();
    await expect(page.getByText('It can only be used once.')).toBeVisible();
  });

  test('an unknown or truncated link is not valid, and a token in the query string is ignored', async ({ page }) => {
    await page.goto('/set-password#token=not-a-real-token');
    await expect(page.getByRole('heading', { level: 1, name: 'This link isn’t valid' })).toBeVisible();

    await page.goto('/set-password?token=also-not-real');
    await expect(page.getByRole('heading', { level: 1, name: 'Open the link in your email again' })).toBeVisible();
  });

  test('the link page is accessible in its invalid state', { tag: ['@a11y'] }, async ({ page, expectAccessible }) => {
    await page.goto('/set-password#token=not-a-real-token');
    await expect(page.getByRole('heading', { level: 1, name: 'This link isn’t valid' })).toBeVisible();
    await expectAccessible();
  });
});
