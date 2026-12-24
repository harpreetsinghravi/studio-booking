import { request as playwrightRequest, type Page } from '@playwright/test';
import { createClass, farDate, inviteStaff, post, TEST_PASSWORD, uniqueName, uniqueTitle } from '../../support/api';
import { signedUpCustomer, signUpLink } from '../../support/customers';
import { expectNoSidewaysScroll } from '../../support/layout';
import { linkIn, newestMailTo } from '../../support/mailpit';
import { expect, test } from '../../fixtures';

const CONSENT =
  'By setting a password you confirm that you are 18 or older, agree to the Terms of booking and have read the Privacy notice.';
const heading = (page: Page, name: string) => page.getByRole('heading', { level: 1, name });

async function choosePassword(page: Page, password = TEST_PASSWORD): Promise<void> {
  await page.getByLabel('New password').fill(password);
  await page.getByLabel('Confirm password').fill(password);
  await page.getByRole('button', { name: 'Set password' }).click();
}

/** What the server answers to a sign-in, asked without the page. */
async function signInStatus(baseURL: string, email: string, password: string): Promise<number> {
  const api = await playwrightRequest.newContext({ baseURL });
  try {
    return (await post(api, '/auth/login', { email, password })).status();
  } finally {
    await api.dispose();
  }
}

test.describe('US-16 choose a password through the emailed link', () => {
  test.describe.configure({ timeout: 90_000 });

  test(
    'the link names the address, states the 18+ line, and the account is ready: back to the class',
    { tag: ['@US-16', '@AC-16.1', '@AC-16.4', '@US-17', '@a11y', '@smoke'] },
    async ({ page, baseURL, expectAccessible }) => {
      const item = await createClass(baseURL!, { title: uniqueTitle('Pinch pots'), date: farDate() });
      await page.goto(`/sign-up?return=${encodeURIComponent(`/classes/${item.id}`)}`);
      const email = `eve-${Date.now().toString(36)}@example.com`;
      await page.getByLabel('Name').fill('Eve Novak');
      await page.getByLabel('Email address').fill(email);
      await page.getByLabel('I’m 18 or older').check();
      await page.getByRole('button', { name: 'Create account' }).click();
      await expect(heading(page, 'Check your email')).toBeVisible();
      const link = await signUpLink(email);

      await page.goto(link.path);
      await expect(page.getByRole('button', { name: 'Set password' })).toBeVisible();
      // The token leaves the address (and the history) at once.
      await expect(page).toHaveURL(/\/set-password$/);
      await expect(page).toHaveTitle(/^Set your password \| /);
      await expect(page.getByRole('main').getByText(email, { exact: true })).toBeVisible();
      // For password managers: there, but not reached or read.
      const address = page.locator('#set-password-email');
      await expect(address).toHaveValue(email);
      await expect(address).toHaveAttribute('autocomplete', 'username');
      await expect(address).not.toBeEditable();
      const form = page.getByRole('main').locator('form');
      await expect(form).toContainText(CONSENT);
      await expect(page.getByRole('button', { name: 'Set password' })).toHaveAccessibleDescription(
        new RegExp('18 or older, agree to the Terms of booking'),
      );
      for (const name of ['Terms of booking', 'Privacy notice']) {
        await expect(form.getByRole('link', { name })).toHaveAttribute('target', '_blank');
      }
      // Customers keep the site's header.
      await expect(page.getByRole('banner').getByRole('link', { name: 'Fig Street Pottery' })).toBeVisible();
      await expectAccessible();
      await expectNoSidewaysScroll(page, 'set password');

      await choosePassword(page, 'glaze kiln 22!'); // 14 characters
      await expect(page.getByRole('alert')).toContainText('Use at least 15 characters');
      await expect(page.getByRole('alert')).toBeFocused();
      await expectAccessible();

      await choosePassword(page);
      await expect(heading(page, 'Your account is ready')).toBeFocused();
      await expectAccessible();
      await page.getByRole('main').getByRole('link', { name: 'Sign in' }).click();
      await expect(page.getByText(`Sign in to go back to ${item.title}.`)).toBeVisible();
      await page.getByLabel('Email address').fill(email);
      await page.getByLabel('Password', { exact: true }).fill(TEST_PASSWORD);
      await page.getByRole('button', { name: 'Sign in', exact: true }).click();
      await expect(heading(page, item.title)).toBeFocused();

      // Opened again, signed out: the account is ready.
      await page.context().clearCookies();
      await page.goto(link.path);
      await expect(heading(page, 'Your account is ready')).toBeVisible();
      await expect(page.getByRole('main')).toContainText('You’ve already chosen a password.');
      await expect(page.getByRole('main').getByRole('link', { name: 'Forgot your password?' })).toBeVisible();
      await expectAccessible();
    },
  );

  test.describe('opened but not used', () => {
    test.use({ expectedHttpErrors: [401] });

    // AC-16.5: a mail scanner loads the page with JavaScript on, and does nothing.
    test(
      'changes nothing: no password signs in until one is chosen, and then only that one',
      { tag: ['@US-16', '@AC-16.5', '@a11y'] },
      async ({ page, browser, baseURL, expectAccessible }) => {
        const ana = await signedUpCustomer(baseURL!);
        const link = await signUpLink(ana.email);

        const scanner = await browser.newContext({ baseURL });
        const scanned = await scanner.newPage();
        const posted: string[] = [];
        scanned.on('request', (request) => {
          if (request.method() !== 'GET') posted.push(new URL(request.url()).pathname);
        });
        await scanned.goto(link.path);
        await expect(scanned.getByRole('button', { name: 'Set password' })).toBeVisible();
        await scanner.close();
        expect(posted).toEqual(['/api/v1/auth/link-checks']);

        await page.goto('/sign-in');
        await page.getByLabel('Email address').fill(ana.email);
        await page.getByLabel('Password', { exact: true }).fill(TEST_PASSWORD);
        await page.getByRole('button', { name: 'Sign in', exact: true }).click();
        await expect(page.getByRole('alert')).toContainText('Email or password is incorrect');
        await expectAccessible();

        await page.goto(link.path);
        await choosePassword(page);
        await expect(heading(page, 'Your account is ready')).toBeVisible();
        expect(await signInStatus(baseURL!, ana.email, 'another long password 1')).toBe(401);
        expect(await signInStatus(baseURL!, ana.email, TEST_PASSWORD)).toBe(200);
      },
    );
  });

  // Stubbed: a real link cannot be aged from the browser. The backend tests prove when a link expires.
  test(
    'an expired link offers a new one',
    { tag: ['@US-16', '@AC-16.2', '@a11y'] },
    async ({ page, expectAccessible }) => {
      await page.route('**/api/v1/auth/link-checks', (route) =>
        route.fulfill({ json: { state: 'EXPIRED', purpose: 'CONFIRM_EMAIL' } }),
      );
      let resent: unknown;
      await page.route('**/api/v1/auth/email-confirmations/resend', (route) => {
        resent = route.request().postDataJSON();
        return route.fulfill({ status: 202, body: '' });
      });
      const token = 'a'.repeat(43);
      await page.goto(`/set-password#token=${token}`);
      await expect(heading(page, 'This link has expired')).toBeVisible();
      await expect(page.getByRole('main')).toContainText('Sign-up links work for 24 hours.');
      await expectAccessible();

      const send = page.getByRole('button', { name: 'Send a new link' });
      await send.click();
      await expect(page.getByRole('main').getByRole('status')).toHaveText(
        'We’ve got your request. If a new email arrives at the address the old link went to, open it to choose your ' +
          'password. If nothing arrives in a few minutes, try again in an hour.',
      );
      await expect(send).toBeFocused();
      expect(resent).toEqual({ token });
      await expectAccessible();
      await expectNoSidewaysScroll(page, 'expired link');
    },
  );

  test(
    'a link that is not known offers to sign up again',
    { tag: ['@US-16', '@a11y'] },
    async ({ page, expectAccessible }) => {
      await page.goto(`/set-password#token=${'a'.repeat(43)}`);
      await expect(heading(page, 'This link isn’t valid')).toBeVisible();
      await expectAccessible();
      await page.getByRole('main').getByRole('link', { name: 'sign up again' }).click();
      await expect(heading(page, 'Create an account')).toBeFocused();
    },
  );

  test(
    'asking for a password reset before the link is used sends a new sign-up link',
    { tag: ['@US-16', '@AC-16.6', '@a11y'] },
    async ({ page, baseURL, expectAccessible }) => {
      const eve = await signedUpCustomer(baseURL!);
      const first = await signUpLink(eve.email);

      await page.goto('/sign-in');
      await expect(page.getByRole('main')).toContainText(
        'Just signed up? Use the link in our email to choose a password.',
      );
      await expectAccessible();
      await page.getByRole('link', { name: 'Ask for a new link' }).click();
      await expect(page.getByRole('main')).toContainText('Just signed up? Enter your address');
      await expectAccessible();
      await page.getByLabel('Email address').fill(eve.email);
      await page.getByRole('button', { name: 'Send the link' }).click();
      await expect(page.getByRole('status').filter({ hasText: 'we’ve sent a link' })).toBeFocused();

      const second = await signUpLink(eve.email, first.token);
      await page.goto(second.path);
      await choosePassword(page);
      await expect(heading(page, 'Your account is ready')).toBeVisible();
    },
  );

  test(
    'a staff account takes over an unfinished sign-up, and the old link stops working',
    { tag: ['@US-03', '@AC-03.8', '@a11y'] },
    async ({ page, baseURL, expectAccessible }) => {
      const mira = await signedUpCustomer(baseURL!);
      const old = await signUpLink(mira.email);
      await inviteStaff(baseURL!, { name: uniqueName('Mira', 'Zed'), email: mira.email });
      const invitation = linkIn(await newestMailTo(mira.email, (mail) => linkIn(mail).token !== old.token));

      await page.goto(old.path);
      await expect(heading(page, 'This link isn’t valid')).toBeVisible();
      await expectAccessible();
      await page.goto('about:blank');
      await page.goto(invitation.path);
      await choosePassword(page);
      await expect(heading(page, 'Your account is ready')).toBeVisible();
    },
  );
});
