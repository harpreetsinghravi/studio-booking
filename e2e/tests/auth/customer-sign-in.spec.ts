import { request as playwrightRequest, type Page } from '@playwright/test';
import {
  activeStaff,
  createClass,
  farDate,
  post,
  signedInApi,
  TEST_PASSWORD,
  uniqueName,
  uniqueTitle,
} from '../../support/api';
import { activeCustomer } from '../../support/customers';
import { expectNoSidewaysScroll } from '../../support/layout';
import { linkIn, newestMailTo } from '../../support/mailpit';
import { expect, isHandset, signInAs, test } from '../../fixtures';

const NEW_PASSWORD = 'kiln shelf cobalt glaze 41';
const heading = (page: Page, name: string) => page.getByRole('heading', { level: 1, name });

async function submitSignIn(page: Page, email: string, password = TEST_PASSWORD): Promise<void> {
  await page.getByLabel('Email address').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
}

async function signInCustomer(page: Page, email: string): Promise<void> {
  await page.goto('/sign-in');
  await submitSignIn(page, email);
  await expect(heading(page, 'My bookings')).toBeVisible();
}

async function openMenu(page: Page): Promise<void> {
  if (isHandset(page)) await page.getByRole('button', { name: 'Menu' }).click();
}

async function choosePassword(page: Page, password: string): Promise<void> {
  await page.getByLabel('New password').fill(password);
  await page.getByLabel('Confirm password').fill(password);
  await page.getByRole('button', { name: 'Set password' }).click();
}

/** Asks for a reset on the page and returns the emailed link (not the older sign-up link). */
async function resetLink(page: Page, email: string) {
  await page.goto('/forgot-password');
  await page.getByLabel('Email address').fill(email);
  await page.getByRole('button', { name: 'Send the link' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'we’ve sent a link' })).toBeFocused();
  return linkIn(await newestMailTo(email, (mail) => mail.subject.startsWith('Reset your password')));
}

test.describe('US-17 customer sign-in and sign-out', () => {
  test.describe.configure({ timeout: 90_000 });

  test(
    'signing in from a class comes back to that class',
    { tag: ['@US-17', '@AC-17.1', '@a11y', '@smoke'] },
    async ({ page, baseURL, expectAccessible }) => {
      const item = await createClass(baseURL!, { title: uniqueTitle('Pinch pots'), date: farDate() });
      const ana = await activeCustomer(baseURL!);
      await page.goto(`/classes/${item.id}`);
      const card = page.getByRole('complementary');
      // OI-G2: the button does not promise a booking that isn't open.
      await expect(card).toContainText('Online booking isn’t open yet.');
      await expect(card.getByRole('link', { name: 'Sign in to book' })).toHaveCount(0);
      await expectAccessible();
      await card.getByRole('link', { name: 'Sign in', exact: true }).click();
      await expect(page.getByText(`Sign in to go back to ${item.title}.`)).toBeVisible();
      await expectAccessible();
      await submitSignIn(page, ana.email);

      await expect(heading(page, item.title)).toBeFocused();
      await openMenu(page);
      // The name is the menu's button beside the links, and plain text in the list that a handset opens.
      await expect(page.getByRole('banner').getByText(ana.name).filter({ visible: true })).toBeVisible();
      await expect(card.getByRole('link', { name: 'Sign in', exact: true })).toHaveCount(0);
      await expect(page.getByRole('link', { name: 'Back to classes' })).toHaveCount(0);
      await expectAccessible();
    },
  );

  test.describe('refused', () => {
    test.use({ expectedHttpErrors: [401] });

    test(
      'a wrong password says so',
      { tag: ['@US-17', '@AC-17.2', '@a11y'] },
      async ({ page, baseURL, expectAccessible }) => {
        const ana = await activeCustomer(baseURL!);
        await page.goto('/sign-in');
        await submitSignIn(page, ana.email, 'wrong password here');
        await expect(page.getByRole('alert')).toContainText('Email or password is incorrect');
        await expectAccessible();
      },
    );
  });

  test(
    'after signing out, My bookings asks to sign in',
    { tag: ['@US-17', '@AC-17.3', '@a11y'] },
    async ({ page, baseURL, expectAccessible }) => {
      const ana = await activeCustomer(baseURL!);
      await signInCustomer(page, ana.email);
      await expectAccessible();
      await openMenu(page);
      const account = page.getByRole('banner').getByRole('button', { name: ana.name });
      await account.click();
      await expectAccessible();
      // DI-08: Escape closes the menu and gives the focus back.
      await page.keyboard.press('Escape');
      await expect(account).toBeFocused();
      await expect(page.getByRole('menu')).toHaveCount(0);
      await account.click();
      await page.getByRole('menuitem', { name: 'Sign out' }).click();
      await expect(heading(page, 'Sign in')).toBeFocused();

      await page.goto('/my/bookings');
      await expect(heading(page, 'Sign in')).toBeVisible();
      await expect(page).toHaveURL(/\/sign-in\?return=%2Fmy%2Fbookings$/);
    },
  );

  // R2: a shared computer. The first tab holds a staff member's half-filled form when a customer signs in in the second.
  for (const [state, asked] of [
    ['', false],
    [', and an open question about them', true], // S3: a dialog outlives the page it belongs to
  ] as const)
    test(
      `another person signing in in another tab takes the staff page away, unsaved entries included${state}`,
      { tag: ['@US-17', '@AC-02.5'] },
      async ({ page, context, baseURL }) => {
        const mira = await activeStaff(baseURL!, uniqueName('Shared', 'Zed'));
        const ana = await activeCustomer(baseURL!);
        await signInAs(page, mira.email);
        await page.goto('/office/classes/new');
        await page.getByLabel('Title').fill('Not saved yet');
        if (asked) {
          await page.getByRole('button', { name: 'Sign out' }).first().click();
          await expect(page.getByRole('dialog')).toContainText('Leave without saving?');
        }

        const second = await context.newPage();
        await second.goto('/office/classes');
        await second.getByRole('button', { name: 'Sign out' }).first().click();
        await expect(heading(second, 'Sign in')).toBeVisible();
        await submitSignIn(second, ana.email);
        await expect(heading(second, 'My bookings')).toBeVisible();

        // Tabs of an automated browser are never hidden, so the event that coming back sends is sent here.
        await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
        await expect(heading(page, 'My bookings')).toBeVisible();
        await expect(page.getByRole('dialog')).toHaveCount(0);
        await expect(page.getByText('Not saved yet')).toHaveCount(0);
        await page.goBack();
        await expect(page.getByLabel('Title')).toHaveCount(0);
      },
    );

  test.describe('after a lock', () => {
    test.use({ expectedHttpErrors: [423] });

    // AC-06.7 with a customer (change proposal 1).
    test(
      'a customer is refused until the new password is set, then signs in at once',
      { tag: ['@US-06', '@AC-06.7', '@a11y'] },
      async ({ page, context, baseURL, expectAccessible }) => {
        const ana = await activeCustomer(baseURL!);
        const anonymous = await playwrightRequest.newContext({ baseURL });
        try {
          for (let attempt = 0; attempt < 5; attempt++) {
            await post(anonymous, '/auth/login', { email: ana.email, password: 'wrong password here' }, 401);
          }
        } finally {
          await anonymous.dispose();
        }
        await page.goto('/sign-in');
        await submitSignIn(page, ana.email);
        await expect(page.getByRole('alert')).toContainText('or reset your password to sign in sooner.');
        await expectAccessible();

        const other = await context.newPage();
        const link = await resetLink(other, ana.email);
        // Asking for the link ends nothing.
        await page.getByRole('button', { name: 'Sign in', exact: true }).click();
        await expect(page.getByRole('alert')).toContainText('Too many failed attempts.');
        await other.goto(link.path);
        await choosePassword(other, NEW_PASSWORD);
        await expect(heading(other, 'Your password is changed')).toBeVisible();
        await other.close();

        await submitSignIn(page, ana.email, NEW_PASSWORD);
        await expect(heading(page, 'My bookings')).toBeVisible();
      },
    );
  });

  // OI-B13: the reset criteria again, with a customer.
  test.describe('a customer resets a forgotten password', () => {
    test.use({ expectedHttpErrors: [400, 422] });

    test(
      'by a 60-minute link that ends the other sessions, works once and refuses a short password',
      { tag: ['@US-06', '@AC-06.1', '@AC-06.3', '@AC-06.5', '@AC-06.6', '@a11y'] },
      async ({ page, baseURL, expectAccessible }) => {
        const ana = await activeCustomer(baseURL!);
        const elsewhere = await signedInApi(baseURL!, ana.email, TEST_PASSWORD);
        const link = await resetLink(page, ana.email);
        await page.goto(link.path);
        await choosePassword(page, 'glaze kiln 22!'); // 14 characters
        await expect(page.getByRole('alert')).toContainText('Use at least 15 characters');

        await choosePassword(page, NEW_PASSWORD);
        await expect(heading(page, 'Your password is changed')).toBeFocused();
        await expectAccessible();
        expect((await elsewhere.get('/api/v1/auth/me')).status()).toBe(401);
        await elsewhere.dispose();

        await page.goto('about:blank');
        await page.goto(link.path);
        await expect(heading(page, 'This link no longer works')).toBeVisible();
      },
    );
  });

  test(
    'a customer is refused the back office',
    { tag: ['@US-17', '@a11y'] },
    async ({ page, baseURL, expectAccessible }) => {
      const ana = await activeCustomer(baseURL!);
      await signInCustomer(page, ana.email);
      await page.goto('/office/classes');
      await expect(heading(page, 'You don’t have access to this page')).toBeVisible();
      await expect(page.getByRole('link', { name: 'Go to the home page' })).toHaveAttribute('href', '/');
      await expectAccessible();
      await expectNoSidewaysScroll(page, 'refused');
    },
  );
});
