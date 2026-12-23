import { post, TEST_PASSWORD, uniqueEmail } from '../../support/api';
import { activeCustomer, signUpLink } from '../../support/customers';
import { expectNoSidewaysScroll } from '../../support/layout';
import { newestMailTo } from '../../support/mailpit';
import { expect, tabKey, test } from '../../fixtures';
import { request as playwrightRequest, type Page } from '@playwright/test';

async function fillIn(page: Page, email: string, changes: { name?: string; phone?: string } = {}): Promise<void> {
  await page.getByLabel('Name').fill(changes.name ?? 'Eve Novak');
  await page.getByLabel('Email address').fill(email);
  if (changes.phone !== undefined) await page.getByLabel('Phone (optional)').fill(changes.phone);
  await page.getByLabel('I’m 18 or older').check();
}

const create = (page: Page) => page.getByRole('button', { name: 'Create account' }).click();
const heading = (page: Page, name: string) => page.getByRole('heading', { level: 1, name });

test.describe('US-15 sign up for a customer account', () => {
  test(
    'takes no password, creates an Unconfirmed account and emails a 24-hour link to choose one',
    { tag: ['@US-15', '@AC-15.1', '@a11y', '@smoke'] },
    async ({ page, baseURL, expectAccessible }) => {
      const email = uniqueEmail('eve');
      await page.goto('/sign-up');
      await expect(page).toHaveTitle(/^Create an account \| /);
      await expect(page.locator('input[type="password"]')).toHaveCount(0);
      await expectAccessible();
      await fillIn(page, email);
      await create(page);

      await expect(heading(page, 'Check your email')).toBeFocused();
      await expect(page.getByRole('main')).toContainText(
        `We’ve sent a link to ${email}. Open it to choose your password. It works for 24 hours.`,
      );
      await expect(page.getByRole('main').getByRole('link', { name: 'Sign in' })).toHaveCount(0);
      await expectAccessible();
      await signUpLink(email);
      expect((await newestMailTo(email)).text).toContain('24 hours');
      // Nothing is signed in (OI-5), and no password signs in before one is chosen.
      expect((await page.request.get('/api/v1/auth/me')).status()).toBe(401);
      const api = await playwrightRequest.newContext({ baseURL });
      await post(api, '/auth/login', { email, password: TEST_PASSWORD }, 401);
      await api.dispose();
      await expectNoSidewaysScroll(page, 'check your email');
    },
  );

  test(
    'signing up again, or "Send it again", replaces the first link and the details',
    { tag: ['@US-15', '@AC-15.6', '@US-16', '@AC-16.3', '@a11y'] },
    async ({ page, expectAccessible }) => {
      test.setTimeout(90_000);
      const email = uniqueEmail('eve');
      await page.goto('/sign-up');
      await fillIn(page, email);
      await create(page);
      await expect(heading(page, 'Check your email')).toBeVisible();
      const first = await signUpLink(email);

      const again = page.getByRole('button', { name: 'Send it again' });
      await again.click();
      await expect(page.getByRole('main').getByRole('status')).toHaveText(
        'If nothing arrives in a few minutes, try again in an hour.',
      );
      await expect(again).toBeFocused();
      await expectAccessible();
      const second = await signUpLink(email, first.token);

      // The same result for an address that is already waiting.
      await page.getByRole('button', { name: 'Wrong address? Go back and correct it' }).click();
      await expect(page.getByLabel('Email address')).toBeFocused();
      await expect(page.getByLabel('Email address')).toHaveValue(email);
      await fillIn(page, email, { name: 'Eva Novak' });
      await create(page);
      await expect(heading(page, 'Check your email')).toBeFocused();
      const third = await signUpLink(email, first.token, second.token);

      await page.goto(first.path);
      await expect(heading(page, 'This link has been replaced')).toBeVisible();
      await expectAccessible();
      await page.goto('about:blank');
      await page.goto(third.path);
      await expect(page.getByLabel('Email', { exact: true })).toHaveValue(email);
      await page.getByLabel('New password').fill(TEST_PASSWORD);
      await page.getByLabel('Confirm password').fill(TEST_PASSWORD);
      await page.getByRole('button', { name: 'Set password' }).click();
      await expect(heading(page, 'Your account is ready')).toBeVisible();
      // The details entered last are the account's.
      const signIn = page.waitForResponse('**/api/v1/auth/login');
      await page.getByRole('main').getByRole('link', { name: 'Sign in' }).click();
      await page.getByLabel('Email address').fill(email);
      await page.getByLabel('Password', { exact: true }).fill(TEST_PASSWORD);
      await page.getByRole('button', { name: 'Sign in', exact: true }).click();
      expect(await (await signIn).json()).toMatchObject({ name: 'Eva Novak', status: 'ACTIVE' });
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

      await fillIn(page, 'eve@example', { name: '', phone: 'abc' });
      await create(page);
      for (const message of [
        'Error: Enter an email address like name@example.com',
        'Error: Enter your name',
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
        await activeCustomer(baseURL!, 'Ana Ruiz', email);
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
      await activeCustomer(baseURL!, 'Eve Novak', email);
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
