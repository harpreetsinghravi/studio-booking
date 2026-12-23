import { post, signedInApi, TEST_PASSWORD } from '../../support/api';
import { confirmationLink, signedUpCustomer } from '../../support/customers';
import { expectNoSidewaysScroll } from '../../support/layout';
import { expect, isHandset, test } from '../../fixtures';
import type { Page } from '@playwright/test';

const heading = (page: Page, name: string) => page.getByRole('heading', { level: 1, name });
const banner = (page: Page) => page.getByRole('region', { name: 'Email confirmation' });

async function signIn(page: Page, email: string): Promise<void> {
  await page.goto('/sign-in');
  await page.getByLabel('Email address').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(TEST_PASSWORD);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(heading(page, 'My bookings')).toBeVisible();
}

test.describe('US-16 confirm an email address', () => {
  test.describe.configure({ timeout: 90_000 });
  test.use({ expectedHttpErrors: [422] });

  test(
    'the emailed link makes the account Active and leaves the address at once',
    { tag: ['@US-16', '@AC-16.1', '@a11y', '@smoke'] },
    async ({ page, baseURL, expectAccessible }) => {
      const eve = await signedUpCustomer(baseURL!);
      const link = await confirmationLink(eve.email);
      await page.goto(link.path);

      await expect(heading(page, 'Your email is confirmed')).toBeFocused();
      await expect(page).toHaveURL(/\/confirm-email$/);
      await expect(page).toHaveTitle(/^Your email is confirmed \| /);
      await expectAccessible();
      await expectNoSidewaysScroll(page, 'confirmed');
      const api = await signedInApi(baseURL!, eve.email, TEST_PASSWORD);
      expect(await (await api.get('/api/v1/auth/me')).json()).toMatchObject({ status: 'ACTIVE' });
      await api.dispose();
      // Back does not bring the token back.
      await page.getByRole('main').getByRole('link', { name: 'Sign in' }).click();
      await expect(heading(page, 'Sign in')).toBeVisible();
      await page.goBack();
      await expect(page).toHaveURL(/\/confirm-email$/);
    },
  );

  // Stubbed: a real link cannot be aged from the browser. The backend tests prove when a link expires.
  test(
    'an expired link keeps the account as it is and offers a new one',
    { tag: ['@US-16', '@AC-16.2', '@a11y'] },
    async ({ page, expectAccessible }) => {
      await page.route('**/api/v1/auth/email-confirmations', (route) =>
        route.fulfill({
          status: 422,
          contentType: 'application/problem+json',
          json: { type: 'x/link-expired', title: 'x', status: 422 },
        }),
      );
      let resent: unknown;
      await page.route('**/api/v1/auth/email-confirmations/resend', (route) => {
        resent = route.request().postDataJSON();
        return route.fulfill({ status: 202, body: '' });
      });
      const token = 'a'.repeat(43);
      await page.goto(`/confirm-email#token=${token}`);
      await expect(heading(page, 'This link has expired')).toBeVisible();
      await expect(page.getByRole('main')).toContainText('Confirmation links work for 24 hours.');
      await expectAccessible();

      const send = page.getByRole('button', { name: 'Send a new link' });
      await send.click();
      await expect(page.getByRole('main').getByRole('status')).toContainText('We’ve sent a new link');
      await expect(send).toBeFocused();
      expect(resent).toEqual({ token });
      await expectAccessible();
    },
  );

  test(
    'a newer link replaces the first, and the newer one confirms; opening it again says so',
    { tag: ['@US-16', '@AC-16.3', '@AC-16.4', '@a11y'] },
    async ({ page, baseURL, expectAccessible }) => {
      const eve = await signedUpCustomer(baseURL!);
      const first = await confirmationLink(eve.email);
      const api = await signedInApi(baseURL!, eve.email, TEST_PASSWORD);
      await post(api, '/auth/email-confirmations/resend', {}, 202);
      await api.dispose();
      const second = await confirmationLink(eve.email, first.token);

      await page.goto(first.path);
      await expect(heading(page, 'This link no longer works')).toBeVisible();
      await expectAccessible();

      await page.goto('about:blank');
      await page.goto(second.path);
      await expect(heading(page, 'Your email is confirmed')).toBeVisible();

      await page.goto('about:blank');
      await page.goto(second.path);
      await expect(heading(page, 'Your email is already confirmed')).toBeVisible();
      await expectAccessible();
    },
  );

  test(
    'a bare visit says the link cannot be used',
    { tag: ['@US-16', '@a11y'] },
    async ({ page, expectAccessible }) => {
      await page.goto('/confirm-email');
      await expect(heading(page, 'We can’t use this link')).toBeVisible();
      await expect(page.getByRole('main').getByRole('link', { name: 'Sign in to get a new link' })).toBeVisible();
      await expectAccessible();
      await expectNoSidewaysScroll(page, 'unusable link');
    },
  );

  test(
    'an unconfirmed customer is reminded on every page and can ask for a new link',
    { tag: ['@US-16', '@US-17', '@a11y'] },
    async ({ page, baseURL, expectAccessible }) => {
      const eve = await signedUpCustomer(baseURL!);
      const first = await confirmationLink(eve.email);
      await signIn(page, eve.email);
      await expect(banner(page)).toContainText('Confirm your email address.');
      await expectAccessible();

      const send = banner(page).getByRole('button', { name: 'Send the link again' });
      await send.click();
      await expect(banner(page).getByRole('status')).toContainText(`We’ve sent a new link to ${eve.email}.`);
      await expect(send).toBeFocused();
      await confirmationLink(eve.email, first.token);
      await expectAccessible();
      await expectNoSidewaysScroll(page, 'banner');

      // Confirmed in another tab: the reminder goes when this one is returned to (OI-B2).
      const other = await page.context().newPage();
      await other.goto((await confirmationLink(eve.email, first.token)).path);
      await expect(other.getByRole('heading', { level: 1, name: 'Your email is confirmed' })).toBeVisible();
      await other.close();
      await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
      await expect(banner(page)).toHaveCount(0);
      if (isHandset(page)) await page.getByRole('button', { name: 'Menu' }).click();
      await expect(page.getByRole('navigation', { name: 'Back office' })).toHaveCount(0);
    },
  );
});
