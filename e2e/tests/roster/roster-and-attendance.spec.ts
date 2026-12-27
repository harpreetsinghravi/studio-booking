import type { Browser, Page } from '@playwright/test';
import {
  TEST_PASSWORD,
  activeStaff,
  createClass,
  farDate,
  post,
  signedInApi,
  uniqueName,
  uniqueTitle,
} from '../../support/api';
import { listedClass } from '../../support/class-list';
import { activeCustomer, type Customer } from '../../support/customers';
import { newestMailTo } from '../../support/mailpit';
import { ADMIN_STATE, expect, signInAs, test } from '../../fixtures';

// US-32, US-33, US-24 and AC-20.2 against the real API, and the teacher filter (change proposal 2, D2). The states a
// real server can't be brought into are in roster-3c-states.spec.ts; the time boundaries are backend tests.

async function asCustomer(baseURL: string, who: Customer, path: string, classId: string): Promise<void> {
  const api = await signedInApi(baseURL, who.email, TEST_PASSWORD);
  try {
    await post(api, path, { classId }, 201);
  } finally {
    await api.dispose();
  }
}

/** A customer whose name no other test or run has: the search must find exactly them. */
const customer = (baseURL: string) => activeCustomer(baseURL, uniqueName('Cara', 'Cara'));

/** What the customer sees, signed in in a browser of their own. */
async function inMyBookings(
  browser: Browser,
  baseURL: string,
  who: Customer,
  look: (page: Page) => Promise<void>,
): Promise<void> {
  const context = await browser.newContext({ storageState: { cookies: [], origins: [] } });
  try {
    const page = await context.newPage();
    await page.goto(`${baseURL}/sign-in`);
    await page.getByLabel('Email address').fill(who.email);
    await page.getByLabel('Password', { exact: true }).fill(TEST_PASSWORD);
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'My bookings' })).toBeVisible();
    await look(page);
  } finally {
    await context.close();
  }
}

async function bookFor(page: Page, who: Customer, button: RegExp): Promise<void> {
  await page.getByRole('button', { name: 'Book for a customer' }).first().click();
  const dialog = page.getByRole('dialog', { name: 'Book for a customer' });
  await dialog.getByLabel('Find a customer').fill(who.name);
  await dialog.getByRole('radio', { name: new RegExp(who.email) }).check();
  await dialog.getByRole('button', { name: button }).click();
  await expect(dialog).toHaveCount(0);
}

test.describe('US-24 and US-32: booking for a customer and the waitlist', () => {
  test.describe.configure({ timeout: 180_000 });
  test.use({ storageState: ADMIN_STATE });

  test(
    'staff book the last seat, add another to the waitlist, and still see who waited once the class is cancelled',
    {
      tag: ['@US-24', '@US-32', '@AC-24.1', '@AC-24.2', '@AC-32.1', '@AC-32.2', '@AC-32.4', '@a11y', '@smoke'],
    },
    async ({ page, baseURL, browser, expectAccessible }) => {
      const item = await createClass(baseURL!, { title: uniqueTitle('Pinch pots'), date: farDate(), capacity: 1 });
      const booked = await customer(baseURL!);
      const waits = await customer(baseURL!);
      await page.goto(`/office/classes/${item.id}`);
      await expect(page.getByRole('main')).toContainText('Nobody is waiting');

      await bookFor(page, booked, /^Book Cara/);
      await expect(page.getByRole('status').filter({ hasText: `${booked.name} is booked.` })).toBeVisible();
      await expect(page.getByRole('main')).toContainText('1 / 1 booked');
      await newestMailTo(booked.email, (mail) => /confirmed/i.test(mail.subject));

      await bookFor(page, waits, /to the waitlist$/);
      await expect(
        page.getByRole('status').filter({ hasText: `${waits.name} is number 1 on the waitlist.` }),
      ).toBeVisible();
      await expect(page.getByRole('heading', { name: 'Waitlist (1)' })).toBeVisible();
      await expect(page.getByRole('main')).toContainText(waits.email);
      await expectAccessible();

      // AC-24.2: both see what staff did for them.
      await Promise.all([
        inMyBookings(browser, baseURL!, booked, (theirs) =>
          expect(theirs.getByRole('listitem').filter({ hasText: item.title })).toContainText('Confirmed'),
        ),
        inMyBookings(browser, baseURL!, waits, (theirs) =>
          expect(theirs.getByRole('listitem').filter({ hasText: item.title })).toContainText('Waitlist position 1'),
        ),
      ]);

      await page.getByRole('button', { name: 'Cancel class' }).click();
      // For a moment after the question opens the pointer doesn't count (a double click).
      await expect(page.locator('app-cancel-class-dialog')).not.toHaveClass(/(^| )opening( |$)/);
      await page.getByRole('dialog').getByRole('button', { name: 'Cancel class' }).click();
      await expect(page.getByRole('heading', { name: 'Waiting when the class was cancelled (1)' })).toBeVisible();
      await expect(page.getByRole('main')).toContainText(waits.email);
      await expectAccessible();
    },
  );

  test.describe('a customer', () => {
    test.use({ expectedHttpErrors: [403] });

    test(
      'is refused the waitlist, the search, attendance and booking for others',
      { tag: ['@US-24', '@US-32', '@US-33', '@AC-24.6', '@AC-32.3', '@AC-33.6'] },
      async ({ baseURL }) => {
        const item = await createClass(baseURL!, { title: uniqueTitle('Pinch pots'), date: farDate() });
        const ana = await activeCustomer(baseURL!);
        const api = await signedInApi(baseURL!, ana.email, TEST_PASSWORD);
        try {
          for (const path of [`/staff/classes/${item.id}/waitlist`, '/staff/customers?q=ana']) {
            const response = await api.get(`/api/v1${path}`);
            expect(response.status(), path).toBe(403);
            expect(await response.text()).not.toContain('@example.com');
          }
          const id = '00000000-0000-4000-8000-000000000000';
          await post(api, `/staff/classes/${item.id}/bookings`, { customerId: id }, 403);
          await post(api, `/staff/classes/${item.id}/waitlist-entries`, { customerId: id }, 403);
          await api.get('/api/v1/auth/csrf');
          const xsrf = (await api.storageState()).cookies.find((c) => c.name === 'XSRF-TOKEN')?.value ?? '';
          const mark = await api.put(`/api/v1/staff/bookings/${id}/attendance`, {
            headers: { 'X-XSRF-TOKEN': xsrf },
            data: { value: 'ATTENDED' },
          });
          expect(mark.status()).toBe(403);
        } finally {
          await api.dispose();
        }
      },
    );
  });
});

const STEP = 5 * 60_000;
/** Enough to create the class and book it before it starts: a booking after the start is refused. */
const MARGIN = 90_000;

/**
 * The next studio wall-clock start a real class can have (whole 5 minutes) that leaves the margin: the only way a real
 * class gets to its start in a test. America/New_York is a whole number of hours from UTC, so the step is the same.
 */
function startingSoon(): { date: string; time: string } {
  const start = Math.ceil((Date.now() + MARGIN) / STEP) * STEP;
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/New_York',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    })
      .formatToParts(new Date(start))
      .map((part) => [part.type, part.value]),
  );
  return { date: `${parts['year']}-${parts['month']}-${parts['day']}`, time: `${parts['hour']}:${parts['minute']}` };
}

test.describe('US-33 attendance', () => {
  // The test waits for the class to start: up to six and a half minutes. In every desktop browser: the gate runs Firefox
  // and WebKit as a half of its own, and these criteria need a passing test there too.
  test.describe.configure({ timeout: 600_000 });
  test.skip(({ isMobile }) => isMobile, 'waits for a real start: the desktop browsers cover it');
  test.use({ storageState: ADMIN_STATE });

  test(
    'once the class has started staff mark who came, and the customer sees it under the past',
    { tag: ['@US-33', '@US-20', '@AC-33.1', '@AC-33.2', '@AC-20.2', '@a11y'] },
    async ({ page, baseURL, browser, expectAccessible }) => {
      // The customer first: making one takes emails and several requests, and the start must still be ahead.
      const ana = await activeCustomer(baseURL!);
      const item = await createClass(baseURL!, { title: uniqueTitle('Raku'), ...startingSoon() });
      await asCustomer(baseURL!, ana, '/me/bookings', item.id);
      await page.goto(`/office/classes/${item.id}`);
      await expect(page.getByRole('main')).toContainText('Attendance opens at the start');

      const group = page.getByRole('radiogroup', { name: 'Attendance for Ana Ruiz' });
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
      await group.getByText('No-show').click();
      await expect(page.getByRole('status').filter({ hasText: 'Ana Ruiz marked No-show.' })).toBeVisible();
      await group.getByText('Attended').click();
      await expect(page.getByRole('status').filter({ hasText: 'Ana Ruiz marked Attended.' })).toBeVisible();
      await page.reload();
      await expect(group.getByRole('radio', { name: 'Attended' })).toBeChecked();
      await expectAccessible();

      await inMyBookings(browser, baseURL!, ana, async (theirs) => {
        const past = theirs.getByRole('list', { name: 'Past and cancelled' });
        await expect(past.getByRole('listitem').filter({ hasText: item.title })).toContainText('Attended');
      });
    },
  );
});

test.describe('the teacher filter', () => {
  test.describe.configure({ timeout: 120_000 });

  test(
    'the class list narrows to one teacher, with the price',
    { tag: ['@US-11', '@a11y'] },
    async ({ page, baseURL, expectAccessible }) => {
      const teacher = await activeStaff(baseURL!, uniqueName('Filter', 'Zed'));
      const theirs = await createClass(baseURL!, {
        title: uniqueTitle('Glazing'),
        date: farDate(),
        teacherId: teacher.id,
      });
      const other = await createClass(baseURL!, { title: uniqueTitle('Coil pots'), date: farDate() });
      await signInAs(page, teacher.email);
      await page.getByLabel('Teacher', { exact: true }).selectOption(teacher.id);
      await expect(page).toHaveURL(new RegExp(`teacher=${teacher.id}$`));
      await expect(await listedClass(page, theirs.title)).toContainText('$35');
      await expect(page.getByRole('main')).not.toContainText(other.title);
      await expect(page.getByRole('link', { name: 'Upcoming (1)' })).toBeVisible();
      await expectAccessible();
    },
  );
});
