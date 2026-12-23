import { signedInApi, TEST_PASSWORD, uniqueEmail } from '../../support/api';
import { signedUpCustomer } from '../../support/customers';
import { expectNoSidewaysScroll } from '../../support/layout';
import { newestMailTo } from '../../support/mailpit';
import { expect, tabKey, test } from '../../fixtures';
import type { Page } from '@playwright/test';

async function fillIn(page: Page, email: string, changes: { password?: string; phone?: string } = {}): Promise<void> {
  await page.getByLabel('Name').fill('Eve Novak');
  await page.getByLabel('Email address').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(changes.password ?? TEST_PASSWORD);
  if (changes.phone) await page.getByLabel('Phone (optional)').fill(changes.phone);
  await page.getByLabel('I’m 18 or older').check();
}

const create = (page: Page) => page.getByRole('button', { name: 'Create account' }).click();
const heading = (page: Page, name: string) => page.getByRole('heading', { level: 1, name });

test.describe('US-15 sign up for a customer account', () => {
  test(
    'creates an Unconfirmed account and emails a 24-hour link',
    { tag: ['@US-15', '@AC-15.1', '@a11y', '@smoke'] },
    async ({ page, baseURL, expectAccessible }) => {
      const email = uniqueEmail('eve');
      await page.goto('/sign-up');
      await expect(page).toHaveTitle(/^Create an account \| /);
      await expectAccessible();
      await fillIn(page, email);
      await create(page);

      await expect(heading(page, 'Check your email')).toBeFocused();
      await expect(page.getByRole('main')).toContainText(`We’ve sent a link to ${email}. It works for 24 hours.`);
      await expectAccessible();
      const mail = await newestMailTo(email);
      expect(mail.text).toMatch(/\/confirm-email#token=/);
      expect(mail.text).toContain('24 hours');
      // The account exists, starts Unconfirmed, and signing up started no session (OI-5).
      expect((await page.request.get('/api/v1/auth/me')).status()).toBe(401);
      const api = await signedInApi(baseURL!, email, TEST_PASSWORD);
      expect(await (await api.get('/api/v1/auth/me')).json()).toMatchObject({
        role: 'CUSTOMER',
        status: 'UNCONFIRMED',
      });
      await api.dispose();
      await expectNoSidewaysScroll(page, 'check your email');
    },
  );

  test('needs the 18+ confirmation', { tag: ['@US-15', '@AC-15.2', '@a11y'] }, async ({ page, expectAccessible }) => {
    await page.goto('/sign-up');
    await fillIn(page, uniqueEmail('eve'));
    await page.getByLabel('I’m 18 or older').uncheck();
    await create(page);

    await expect(page.getByRole('alert')).toBeFocused();
    await expect(page.getByRole('alert')).toContainText('You must be 18 or older to book classes');
    await expect(page.getByLabel('I’m 18 or older')).toHaveAttribute('aria-invalid', 'true');
    await expect(page).toHaveTitle(/^Error: Create an account \| /);
    await expectAccessible();
  });

  test(
    'shows the error of each field that fails',
    { tag: ['@US-15', '@AC-15.3', '@a11y'] },
    async ({ page, expectAccessible }) => {
      await page.goto('/sign-up');
      await create(page);
      await expect(page.getByRole('alert')).toContainText('Enter your name');
      await expectAccessible();

      await fillIn(page, 'eve@example', { password: 'glaze kiln 22!', phone: 'abc' });
      await create(page);
      for (const message of [
        'Error: Enter an email address like name@example.com',
        'Error: Use at least 15 characters',
        'Error: Enter a phone number, for example 555-0142',
      ]) {
        await expect(page.getByRole('main').getByText(message)).toBeVisible();
      }
      await expectAccessible();
      await expectNoSidewaysScroll(page, 'sign-up with errors');
    },
  );

  test.describe('an address that already has an account', () => {
    test.use({ expectedHttpErrors: [409] });

    test(
      'is refused in any letter case, with both ways on',
      { tag: ['@US-15', '@AC-15.4', '@a11y'] },
      async ({ page, baseURL, expectAccessible }) => {
        const email = uniqueEmail('ana');
        await signedUpCustomer(baseURL!, email, 'Ana Ruiz');
        await page.goto('/sign-up');
        await fillIn(page, email.toUpperCase());
        await create(page);

        const alert = page.getByRole('alert');
        await expect(alert).toContainText('An account with this email already exists. Sign in or reset your password.');
        await expect(alert.getByRole('link', { name: 'reset your password' })).toBeVisible();
        await expectAccessible();
        await alert.getByRole('link', { name: 'Sign in' }).click();
        await expect(heading(page, 'Sign in')).toBeFocused();
      },
    );
  });

  test(
    'links the privacy notice and the terms before the button, without losing what was typed',
    { tag: ['@US-15', '@AC-15.5', '@US-40'] },
    async ({ page, context, browserName }) => {
      await page.goto('/sign-up');
      await page.getByLabel('Name').fill('Eve Novak');
      const main = page.getByRole('main');
      for (const [link, title] of [
        ['Terms of booking', 'Terms of booking'],
        ['Privacy notice', 'Privacy notice'],
      ]) {
        const opened = context.waitForEvent('page');
        await main.getByRole('link', { name: link }).click();
        const other = await opened;
        await expect(other.getByRole('heading', { level: 1, name: title })).toBeVisible();
        await other.close();
      }
      await expect(page.getByLabel('Name')).toHaveValue('Eve Novak');
      // Before the button in the keyboard order too.
      await page.getByLabel('I’m 18 or older').focus();
      await page.keyboard.press(tabKey(browserName));
      await expect(main.getByRole('link', { name: 'Terms of booking' })).toBeFocused();
    },
  );

  // OI-E1, OI-E2: one email input, the same in every browser.
  test(
    'keeps spaces typed before an address, and refuses an accented domain in every browser',
    { tag: ['@US-15', '@a11y'] },
    async ({ page }) => {
      await page.goto('/sign-up');
      const email = page.getByLabel('Email address');
      await email.pressSequentially('  eve@example.com');
      await expect(email).toHaveValue('  eve@example.com');

      await email.fill('eve@bücher.example');
      await email.blur();
      await expect(email).toHaveValue('eve@bücher.example');
      await expect(page.getByRole('main')).toContainText('Error: Enter an email address like name@example.com');
    },
  );

  test(
    'an address stored in its xn-- form signs in as typed, with spaces around it',
    { tag: ['@US-15', '@US-17'] },
    async ({ page, baseURL }) => {
      const email = uniqueEmail('eve').replace('@example.com', '@xn--bcher-kva.example');
      await signedUpCustomer(baseURL!, email);
      await page.goto('/sign-in');
      await page.getByLabel('Email address').pressSequentially(`  ${email} `);
      await page.getByLabel('Password', { exact: true }).fill(TEST_PASSWORD);
      await page.getByRole('button', { name: 'Sign in', exact: true }).click();
      await expect(heading(page, 'My bookings')).toBeVisible();
    },
  );

  test.describe('when the answer is lost', () => {
    test.use({ expectedHttpErrors: [500] });

    test(
      'nothing is claimed, the entries stay and the focus is on the reason',
      { tag: ['@US-15', '@a11y'] },
      async ({ page, expectAccessible }) => {
        await page.route('**/api/v1/auth/sign-up', (route) => route.fulfill({ status: 500, body: '' }));
        await page.goto('/sign-up');
        await fillIn(page, uniqueEmail('eve'));
        await create(page);
        await expect(page.getByRole('alert')).toContainText(
          'We couldn’t confirm whether your account was created. Check your email',
        );
        await expect(page.getByRole('alert')).toBeFocused();
        await expect(page.getByLabel('Name')).toHaveValue('Eve Novak');
        await expectAccessible();
      },
    );
  });
});
