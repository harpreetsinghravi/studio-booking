import { readFile } from 'node:fs/promises';
import type { APIRequestContext, Page } from '@playwright/test';
import {
  TEST_PASSWORD,
  adminApi,
  anonymousApi,
  createClass,
  farDate,
  post,
  signedInApi,
  uniqueName,
  uniqueTitle,
} from '../../support/api';
import { activeCustomer, type Customer } from '../../support/customers';
import { mailCountTo, newestMailTo } from '../../support/mailpit';
import { startingSoon } from '../../support/studio-time';
import { ADMIN_STATE, expect, test } from '../../fixtures';

// US-25, US-36 and US-37 (SCR-09) against the real API. The states a real server can't be brought into from a browser
// are in account-states.spec.ts; the retention, the closure log and the races are backend tests.

const customer = (baseURL: string, first = 'Ana') => activeCustomer(baseURL, uniqueName(first, first));

async function signIn(page: Page, who: Customer): Promise<void> {
  await page.goto('/sign-in');
  await page.getByLabel('Email address').fill(who.email);
  await page.getByLabel('Password', { exact: true }).fill(TEST_PASSWORD);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'My bookings' })).toBeVisible();
}

async function toMyAccount(page: Page, who: Customer): Promise<void> {
  await signIn(page, who);
  await page.goto('/my/account');
  await expect(page.getByLabel('Name', { exact: true })).toHaveValue(who.name);
}

async function as<T>(baseURL: string, who: Customer, run: (api: APIRequestContext) => Promise<T>): Promise<T> {
  const api = await signedInApi(baseURL, who.email, TEST_PASSWORD);
  try {
    return await run(api);
  } finally {
    await api.dispose();
  }
}

const book = (baseURL: string, who: Customer, classId: string, path = '/me/bookings') =>
  as(baseURL, who, async (api) => {
    const response = await post(api, path, { classId }, 201);
    return ((await response.json()) as { id: string }).id;
  });

async function idOf(api: APIRequestContext): Promise<string> {
  return ((await (await api.get('/api/v1/auth/me')).json()) as { id: string }).id;
}

async function downloaded(page: Page) {
  const arrives = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download my data' }).click();
  const file = await arrives;
  expect(file.suggestedFilename()).toMatch(/^studio-booking-my-data-\d{4}-\d{2}-\d{2}\.json$/);
  return JSON.parse(await readFile(await file.path(), 'utf8')) as {
    account: { name: string; email: string; phone: string | null; signedUpAt: string };
    bookings: unknown[];
    waitlistEntries: unknown[];
    attendanceMarks: { value: string }[];
  };
}

async function closeAccount(page: Page, password = TEST_PASSWORD): Promise<void> {
  await page.getByLabel('Enter your password to confirm').fill(password);
  await page.getByRole('button', { name: 'Close my account…' }).click();
  const dialog = page.getByRole('dialog');
  // For a moment after the question opens the pointer doesn't count (a double click).
  await expect(dialog.locator('app-confirm-dialog')).not.toHaveClass(/(^| )opening( |$)/);
  await dialog.getByRole('button', { name: 'Close account' }).click();
}

async function canSignIn(baseURL: string, who: Customer): Promise<number> {
  const api = await anonymousApi(baseURL);
  try {
    return (await post(api, '/auth/login', { email: who.email, password: TEST_PASSWORD })).status();
  } finally {
    await api.dispose();
  }
}

test.describe('US-25 correct my details', () => {
  test.describe.configure({ timeout: 120_000 });

  test(
    'a changed phone is saved and on the roster of a booked class; an empty name is not saved',
    { tag: ['@US-25', '@AC-25.1', '@AC-25.2', '@a11y', '@smoke'] },
    async ({ page, baseURL, expectAccessible }) => {
      const item = await createClass(baseURL!, { title: uniqueTitle('Pinch pots'), date: farDate() });
      const ana = await customer(baseURL!);
      await book(baseURL!, ana, item.id);
      await toMyAccount(page, ana);
      await expectAccessible();
      await page.getByLabel('Phone (optional)').fill('555-0142');
      await page.getByRole('button', { name: 'Save details' }).click();
      await expect(page.getByRole('status').filter({ hasText: 'Details saved.' })).toBeVisible();
      await page.getByLabel('Name', { exact: true }).fill('');
      await page.getByRole('button', { name: 'Save details' }).click();
      await expect(page.getByRole('alert')).toContainText('Enter your name');
      await page.reload();
      // Nothing was saved of the second press.
      await expect(page.getByLabel('Name', { exact: true })).toHaveValue(ana.name);
      await expect(page.getByLabel('Phone (optional)')).toHaveValue('555-0142');
      const staff = await adminApi(baseURL!);
      try {
        const roster = await (await staff.get(`/api/v1/staff/classes/${item.id}/roster`)).text();
        expect(roster).toContain('555-0142');
      } finally {
        await staff.dispose();
      }
    },
  );

  test.describe('somebody else’s account', () => {
    test.use({ expectedHttpErrors: [404, 409] });

    test(
      'a change, a download and a closure can’t be aimed at another account',
      { tag: ['@US-25', '@US-36', '@US-37', '@AC-25.3', '@AC-36.3', '@AC-37.5'] },
      async ({ baseURL }) => {
        const ana = await customer(baseURL!);
        const ben = await customer(baseURL!, 'Ben');
        const anaId = await as(baseURL!, ana, idOf);
        await as(baseURL!, ben, async (api) => {
          await api.get('/api/v1/auth/csrf');
          const xsrf = (await api.storageState()).cookies.find((c) => c.name === 'XSRF-TOKEN')?.value ?? '';
          const read = await api.get('/api/v1/me/profile');
          const forAna = { 'X-XSRF-TOKEN': xsrf, 'X-Account-Id': anaId };
          const change = await api.put('/api/v1/me/profile', {
            headers: { ...forAna, 'If-Match': read.headers()['etag'] ?? '' },
            data: { name: 'Taken Over', phone: null },
          });
          expect(change.status()).toBe(409);
          const closure = await api.post('/api/v1/me/closure', { headers: forAna, data: { password: TEST_PASSWORD } });
          expect(closure.status()).toBe(409);
          // No operation takes an account id: an address that names one is not there.
          expect((await api.get(`/api/v1/me/profile/${anaId}`)).status()).toBe(404);
          expect((await api.get(`/api/v1/me/data-export/${anaId}`)).status()).toBe(404);
          const own = await (await api.get('/api/v1/me/data-export')).text();
          expect(own).toContain(ben.email);
          expect(own).not.toContain(ana.email);
          expect(own).not.toContain(anaId);
        });
        await as(baseURL!, ana, async (api) => {
          const profile = (await (await api.get('/api/v1/me/profile')).json()) as { name: string };
          expect(profile.name).toBe(ana.name);
        });
      },
    );
  });
});

test.describe('US-36 and US-37: download and close', () => {
  test.describe.configure({ timeout: 180_000 });

  test(
    'with no bookings the file holds the account and empty lists',
    { tag: ['@US-36', '@AC-36.2'] },
    async ({ page, baseURL }) => {
      const ana = await customer(baseURL!);
      await toMyAccount(page, ana);
      const data = await downloaded(page);
      expect(data.account).toMatchObject({ name: ana.name, email: ana.email });
      expect(data.account.signedUpAt).toBeTruthy();
      expect([data.bookings, data.waitlistEntries, data.attendanceMarks]).toEqual([[], [], []]);
    },
  );

  test.describe('a wrong password', () => {
    test.use({ expectedHttpErrors: [422] });

    test(
      'leaves the account open',
      { tag: ['@US-37', '@AC-37.4', '@a11y'] },
      async ({ page, baseURL, expectAccessible }) => {
        const ana = await customer(baseURL!);
        await toMyAccount(page, ana);
        await closeAccount(page, 'not the right password at all');
        await expect(page.getByRole('alert')).toContainText('Your password is incorrect. Your account is still open.');
        await expectAccessible();
        expect(await canSignIn(baseURL!, ana)).toBe(200);
      },
    );
  });

  test(
    'closing: the seat goes to the person waiting, one email, signed out for good, and the address is free again',
    { tag: ['@US-37', '@AC-37.1', '@AC-37.3', '@a11y', '@smoke'] },
    async ({ page, baseURL, expectAccessible }) => {
      const item = await createClass(baseURL!, { title: uniqueTitle('Pinch pots'), date: farDate(), capacity: 1 });
      const ana = await customer(baseURL!);
      const ben = await customer(baseURL!, 'Ben');
      await book(baseURL!, ana, item.id);
      await book(baseURL!, ben, item.id, '/me/waitlist-entries');
      await newestMailTo(ana.email, (mail) => /confirmed/i.test(mail.subject));
      await toMyAccount(page, ana);
      await expect(page.getByRole('main')).toContainText('Your booking for a class that hasn’t started is cancelled');
      await closeAccount(page);
      await expect(page.getByRole('heading', { level: 1, name: 'Your account is closed' })).toBeFocused();
      await expectAccessible();

      await as(baseURL!, ben, async (api) => {
        const items = await (await api.get('/api/v1/me/booking-items?scope=UPCOMING')).text();
        expect(items).toContain('"CONFIRMED"');
      });
      await newestMailTo(ana.email, (mail) => /account .*is closed/i.test(mail.subject));
      // The outbox is a queue, so by now all have arrived: the password, the booking and the closing. No cancellation.
      expect(await mailCountTo(ana.email)).toBe(3);

      await page.goto('/my/account');
      await expect(page).toHaveURL(/\/sign-in/);
      expect(await canSignIn(baseURL!, ana)).toBe(401);
      const anonymous = await anonymousApi(baseURL!);
      try {
        await post(anonymous, '/auth/sign-up', { name: 'Ana Again', email: ana.email, adultConfirmed: true }, 201);
      } finally {
        await anonymous.dispose();
      }
    },
  );
});

test.describe('US-36 and US-37 with a class that has been attended', () => {
  // Waits for a real start (see roster-and-attendance.spec.ts).
  test.describe.configure({ timeout: 600_000 });
  test.skip(({ isMobile }) => isMobile, 'waits for a real start: the desktop browsers cover it');
  test.use({ storageState: ADMIN_STATE });

  test(
    'the file holds the bookings, the waitlist place and the mark; afterwards the roster counts it without a name',
    { tag: ['@US-36', '@US-37', '@AC-36.1', '@AC-37.2'] },
    async ({ page, baseURL, browser }) => {
      const ana = await customer(baseURL!);
      const ben = await customer(baseURL!, 'Ben');
      const soon = await createClass(baseURL!, { title: uniqueTitle('Raku'), ...startingSoon() });
      await book(baseURL!, ana, soon.id);
      for (const title of ['Pinch pots', 'Glazing']) {
        const item = await createClass(baseURL!, { title: uniqueTitle(title), date: farDate() });
        await book(baseURL!, ana, item.id);
      }
      const full = await createClass(baseURL!, { title: uniqueTitle('Coil pots'), date: farDate(), capacity: 1 });
      await book(baseURL!, ben, full.id);
      await book(baseURL!, ana, full.id, '/me/waitlist-entries');

      await page.goto(`/office/classes/${soon.id}`);
      const group = page.getByRole('radiogroup', { name: `Attendance for ${ana.name}` });
      await expect
        .poll(
          async () => {
            await page.reload();
            await expect(page.getByRole('heading', { name: /Booked \(1\)/ })).toBeVisible();
            return group.count();
          },
          { timeout: 420_000, intervals: [10_000] },
        )
        .toBe(1);
      await group.getByText('Attended').click();
      await expect(page.getByRole('status').filter({ hasText: 'marked Attended.' })).toBeVisible();

      const own = await browser.newContext({ baseURL, storageState: { cookies: [], origins: [] } });
      try {
        const theirs = await own.newPage();
        await toMyAccount(theirs, ana);
        const data = await downloaded(theirs);
        expect(data.account).toMatchObject({ name: ana.name, email: ana.email });
        expect(data.bookings).toHaveLength(3);
        expect(data.waitlistEntries).toHaveLength(1);
        expect(data.attendanceMarks.map((mark) => mark.value)).toEqual(['ATTENDED']);
        await closeAccount(theirs);
        await expect(theirs.getByRole('heading', { level: 1, name: 'Your account is closed' })).toBeVisible();
      } finally {
        await own.close();
      }

      await page.reload();
      await expect(page.getByRole('main')).toContainText('Former customer');
      await expect(page.getByRole('main')).toContainText('Attended');
      await expect(page.getByRole('main')).not.toContainText(ana.name);
      await expect(page.getByRole('main')).not.toContainText(ana.email);
    },
  );
});
