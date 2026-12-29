import type { APIRequestContext, Page } from '@playwright/test';
import {
  TEST_PASSWORD,
  activeStaff,
  anonymousApi,
  post,
  signedInApi,
  uniqueEmail,
  uniqueName,
} from '../../support/api';
import { activeCustomer, signUpLink, signedUpCustomer, type Customer } from '../../support/customers';
import { linkIn, newestMailTo } from '../../support/mailpit';
import { expect, test } from '../../fixtures';

// US-34 and US-35 (SCR-05, SCR-09, SCR-16) against the real API. The states a real server can't be brought into from a
// browser are in credentials-states.spec.ts; the expiry, the limits and the races are backend tests. Nothing here
// reloads a page while waiting: a reload cuts requests off, which the browser logs.

const NEW_PASSWORD = 'speckled stoneware bowl 23';

const customer = (baseURL: string, first = 'Ana') => activeCustomer(baseURL, uniqueName(first, first));

async function signIn(page: Page, email: string, password = TEST_PASSWORD): Promise<void> {
  await page.goto('/sign-in');
  await page.getByLabel('Email address').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
}

async function toMyAccount(page: Page, who: Customer): Promise<void> {
  await signIn(page, who.email);
  await expect(page.getByRole('heading', { level: 1, name: 'My bookings' })).toBeVisible();
  await page.goto('/my/account');
  await expect(page.getByLabel('Name', { exact: true })).toHaveValue(who.name);
}

async function askForChange(page: Page, address: string): Promise<void> {
  await page.getByLabel('New email').fill(address);
  await page.getByRole('button', { name: 'Send confirmation link' }).click();
}

async function changePassword(page: Page, current = TEST_PASSWORD, next = NEW_PASSWORD): Promise<void> {
  await page.getByLabel('Current password', { exact: true }).fill(current);
  await page.getByLabel('New password', { exact: true }).fill(next);
  await page.getByLabel('Confirm new password').fill(next);
  await page.getByRole('button', { name: 'Change password' }).click();
}

const changeLink = async (address: string) =>
  linkIn(await newestMailTo(address, (mail) => mail.text.includes('/confirm-email#token='))).path;

async function signInStatus(baseURL: string, email: string, password = TEST_PASSWORD): Promise<number> {
  const api = await anonymousApi(baseURL);
  try {
    return (await post(api, '/auth/login', { email, password })).status();
  } finally {
    await api.dispose();
  }
}

const me = async (api: APIRequestContext) => (await api.get('/api/v1/auth/me')).status();

const sent = (page: Page) => page.getByRole('status').filter({ hasText: 'We’ve sent a confirmation link to' });

const confirm = (page: Page) => page.getByRole('button', { name: 'Confirm this address' });

test.describe('US-34 change the email address', () => {
  test.describe.configure({ timeout: 150_000 });

  test(
    'the address changes only when the button on the linked page is pressed, and then signs in',
    { tag: ['@US-34', '@AC-34.1', '@AC-34.2', '@a11y'] },
    async ({ page, baseURL, expectAccessible }) => {
      const ana = await customer(baseURL!);
      const address = uniqueEmail('ana-new');
      await toMyAccount(page, ana);
      await askForChange(page, address);
      await expect(sent(page)).toContainText(`You’ll keep signing in with ${ana.email} until you confirm.`);
      await expectAccessible();

      const link = await changeLink(address);
      await page.goto(link);
      await expect(confirm(page)).toBeVisible();
      // Opening it changed nothing.
      expect(await signInStatus(baseURL!, ana.email)).toBe(200);
      await expectAccessible();
      await confirm(page).click();
      await expect(page.getByRole('heading', { level: 1 })).toHaveText('Your new email address is confirmed');
      await expectAccessible();
      expect(await signInStatus(baseURL!, address)).toBe(200);
    },
  );

  test.describe('refusals', () => {
    test.use({ expectedHttpErrors: [409, 422] });

    test(
      'an address that another account has is refused',
      { tag: ['@US-34', '@AC-34.3', '@a11y'] },
      async ({ page, baseURL, expectAccessible }) => {
        const ana = await customer(baseURL!);
        const ben = await customer(baseURL!, 'Ben');
        await toMyAccount(page, ana);
        await askForChange(page, ben.email);
        await expect(page.getByRole('alert')).toContainText('This email address is already in use');
        await expectAccessible();
      },
    );

    test(
      'another account can’t be named: nothing is changed and no link is sent',
      { tag: ['@US-34', '@AC-34.4'] },
      async ({ baseURL }) => {
        const ana = await customer(baseURL!);
        const ben = await customer(baseURL!, 'Ben');
        const address = uniqueEmail('taken-over');
        const anas = await signedInApi(baseURL!, ana.email, TEST_PASSWORD);
        const bens = await signedInApi(baseURL!, ben.email, TEST_PASSWORD);
        try {
          const anaId = ((await (await anas.get('/api/v1/auth/me')).json()) as { id: string }).id;
          await bens.get('/api/v1/auth/csrf');
          const xsrf = (await bens.storageState()).cookies.find((c) => c.name === 'XSRF-TOKEN')?.value ?? '';
          const refused = await bens.post('/api/v1/me/email-change', {
            headers: { 'X-XSRF-TOKEN': xsrf, 'X-Account-Id': anaId },
            data: { newEmail: address },
          });
          expect(refused.status()).toBe(409);
          const profile = (await (await anas.get('/api/v1/me/profile')).json()) as { pendingEmail: string | null };
          expect(profile.pendingEmail).toBeNull();
        } finally {
          await anas.dispose();
          await bens.dispose();
        }
      },
    );

    test(
      'changing the password cancels the waiting change: the link no longer works',
      { tag: ['@US-34', '@US-35', '@AC-34.5', '@a11y'] },
      async ({ page, baseURL, expectAccessible }) => {
        const ana = await customer(baseURL!);
        const address = uniqueEmail('ana-new');
        await toMyAccount(page, ana);
        await askForChange(page, address);
        await expect(sent(page)).toBeVisible();
        const link = await changeLink(address);
        await changePassword(page);
        await expect(page.getByRole('status').filter({ hasText: 'Password changed.' })).toContainText(
          'Your email change was cancelled.',
        );
        await page.goto(link);
        await expect(page.getByRole('heading', { level: 1 })).toHaveText('This link no longer works');
        await expectAccessible();
        expect(await signInStatus(baseURL!, ana.email, NEW_PASSWORD)).toBe(200);
      },
    );

    test(
      'an unfinished sign-up with the address stays until the change is confirmed, then goes',
      { tag: ['@US-34', '@AC-34.6'] },
      async ({ page, baseURL }) => {
        const ana = await customer(baseURL!);
        const eve = await signedUpCustomer(baseURL!);
        const signUp = await signUpLink(eve.email);
        await toMyAccount(page, ana);
        await askForChange(page, eve.email);
        await expect(sent(page)).toBeVisible();
        await page.goto(await changeLink(eve.email));
        await confirm(page).click();
        await expect(page.getByRole('heading', { level: 1 })).toHaveText('Your new email address is confirmed');
        await page.goto(signUp.path);
        await expect(page.getByRole('heading', { level: 1 })).toHaveText('This link isn’t valid');
      },
    );

    test(
      'a password set through the sign-up link first: the confirmation is refused',
      { tag: ['@US-34', '@AC-34.6', '@a11y'] },
      async ({ page, baseURL, expectAccessible }) => {
        const ana = await customer(baseURL!);
        const eve = await signedUpCustomer(baseURL!);
        const signUp = await signUpLink(eve.email);
        await toMyAccount(page, ana);
        await askForChange(page, eve.email);
        await expect(sent(page)).toBeVisible();
        const link = await changeLink(eve.email);
        const api = await anonymousApi(baseURL!);
        try {
          await post(api, '/auth/password-sets', { token: signUp.token, newPassword: TEST_PASSWORD }, 204);
        } finally {
          await api.dispose();
        }
        await page.goto(link);
        await confirm(page).click();
        await expect(page.getByRole('heading', { level: 1 })).toHaveText('This email address is already in use');
        await expectAccessible();
        expect(await signInStatus(baseURL!, ana.email)).toBe(200);
      },
    );
  });
});

test.describe('US-35 change the password', () => {
  test.describe.configure({ timeout: 150_000 });

  test(
    'this session goes on, the other ends, and the new password signs in',
    { tag: ['@US-35', '@AC-35.1', '@a11y'] },
    async ({ page, baseURL, expectAccessible }) => {
      const ana = await customer(baseURL!);
      await toMyAccount(page, ana);
      const elsewhere = await signedInApi(baseURL!, ana.email, TEST_PASSWORD);
      try {
        await changePassword(page);
        await expect(page.getByRole('status').filter({ hasText: 'Password changed.' })).toBeVisible();
        await expect(page.getByLabel('Current password', { exact: true })).toHaveValue('');
        await expectAccessible();
        expect(await me(elsewhere)).toBe(401);
      } finally {
        await elsewhere.dispose();
      }
      // Still signed in here: a save goes through.
      await page.getByLabel('Phone (optional)').fill('555-0142');
      await page.getByRole('button', { name: 'Save details' }).click();
      await expect(page.getByRole('status').filter({ hasText: 'Details saved.' })).toBeVisible();
      expect(await signInStatus(baseURL!, ana.email, NEW_PASSWORD)).toBe(200);
    },
  );

  test.describe('a wrong current password', () => {
    test.use({ expectedHttpErrors: [422] });

    test('changes nothing', { tag: ['@US-35', '@AC-35.2', '@a11y'] }, async ({ page, baseURL, expectAccessible }) => {
      const ana = await customer(baseURL!);
      await toMyAccount(page, ana);
      await changePassword(page, 'not the right password at all');
      await expect(page.getByRole('alert')).toContainText('Your current password is incorrect');
      await expectAccessible();
      expect(await signInStatus(baseURL!, ana.email)).toBe(200);
    });
  });

  test(
    'the request names no account: another one can’t be aimed at',
    { tag: ['@US-35', '@AC-35.3'] },
    async ({ baseURL }) => {
      const ana = await customer(baseURL!);
      const ben = await customer(baseURL!, 'Ben');
      const anas = await signedInApi(baseURL!, ana.email, TEST_PASSWORD);
      const bens = await signedInApi(baseURL!, ben.email, TEST_PASSWORD);
      try {
        const anaId = ((await (await anas.get('/api/v1/auth/me')).json()) as { id: string }).id;
        const passwords = { currentPassword: TEST_PASSWORD, newPassword: NEW_PASSWORD };
        const refused = await post(bens, '/auth/password-change', { ...passwords, accountId: anaId });
        expect(refused.status()).toBe(400);
      } finally {
        await anas.dispose();
        await bens.dispose();
      }
      expect(await signInStatus(baseURL!, ana.email)).toBe(200);
    },
  );

  test(
    'a teacher changes their own on the profile page',
    { tag: ['@US-35', '@AC-35.1', '@a11y'] },
    async ({ page, baseURL, expectAccessible }) => {
      const mira = await activeStaff(baseURL!, uniqueName('Mira', 'Mira'));
      await signIn(page, mira.email);
      await expect(page.getByRole('heading', { level: 1, name: 'Classes' })).toBeVisible();
      await page.goto('/office/profile');
      await expect(page.getByRole('main')).toContainText(`Signed in as ${mira.name} (Teacher)`);
      await changePassword(page);
      await expect(page.getByRole('status').filter({ hasText: 'Password changed.' })).toBeVisible();
      await expectAccessible();
      expect(await signInStatus(baseURL!, mira.email, NEW_PASSWORD)).toBe(200);
    },
  );
});
