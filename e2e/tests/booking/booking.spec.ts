import { request as playwrightRequest, type Browser, type Page } from '@playwright/test';
import { TEST_PASSWORD, createClass, farDate, post, signedInApi, studioDateIn, uniqueTitle } from '../../support/api';
import { activeCustomer, signedUpCustomer, type Customer } from '../../support/customers';
import { expectNoSidewaysScroll } from '../../support/layout';
import { mailCountTo, newestMailTo } from '../../support/mailpit';
import { expect, test } from '../../fixtures';

// US-18 and US-19 against the real API. The time boundaries (AC-18.5 at the second) and 20 at once (AC-19.1) are
// backend tests; started and cancelled refusals are in booking-states.spec.ts.

const card = (page: Page) => page.getByRole('complementary');
const book = (page: Page) => card(page).getByRole('button', { name: 'Book a seat' });

async function signInFromClass(page: Page, classId: string, email: string): Promise<void> {
  await page.goto(`/classes/${classId}`);
  await card(page).getByRole('link', { name: 'Sign in to book' }).click();
  await page.getByLabel('Email address').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(TEST_PASSWORD);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(card(page).getByRole('button', { name: /^Book/ })).toBeVisible();
}

/** A customer in a browser context of their own, on the class page and ready to book. */
async function readyToBook(browser: Browser, baseURL: string, classId: string, who: Customer): Promise<Page> {
  const context = await browser.newContext({ baseURL });
  const page = await context.newPage();
  await signInFromClass(page, classId, who.email);
  return page;
}

async function seatsLeft(baseURL: string, classId: string): Promise<number> {
  const api = await playwrightRequest.newContext({ baseURL });
  try {
    return ((await (await api.get(`/api/v1/classes/${classId}`)).json()) as { seatsLeft: number }).seatsLeft;
  } finally {
    await api.dispose();
  }
}

/** New York's date and time about three hours from now, on a 5-minute step: inside the 24 hours. */
function soon(): { date: string; time: string } {
  const at = new Date(Math.ceil((Date.now() + 3 * 3_600_000) / 300_000) * 300_000);
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/New_York',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(at);
  const of = (type: string) => parts.find((part) => part.type === type)?.value ?? '';
  return { date: `${of('year')}-${of('month')}-${of('day')}`, time: `${of('hour')}:${of('minute')}` };
}

test.describe('US-18 book a seat', () => {
  test.describe.configure({ timeout: 90_000 });

  test(
    'signing in from the class comes back to book it; the seat is confirmed, counted and emailed',
    { tag: ['@US-18', '@AC-18.1', '@AC-18.9', '@a11y', '@smoke'] },
    async ({ page, baseURL, expectAccessible }) => {
      const item = await createClass(baseURL!, { title: uniqueTitle('Pinch pots'), date: farDate() });
      const ana = await activeCustomer(baseURL!);
      await signInFromClass(page, item.id, ana.email);
      await expect(page.getByRole('heading', { level: 1, name: item.title })).toBeFocused();
      await expect(card(page)).toContainText('6 seats left of 6');
      await expectAccessible();
      await expectNoSidewaysScroll(page, 'ready to book');

      await book(page).click();
      await expect(card(page).getByRole('status')).toContainText(`We’ve emailed the details to ${ana.email}.`);
      await expect(card(page)).toContainText('5 seats left of 6');
      await expect(card(page).getByRole('status')).toContainText('Cancel online until');
      await expect(card(page)).toBeFocused();
      await expect(card(page).getByRole('button')).toHaveCount(0);
      await expectAccessible();
      await expectNoSidewaysScroll(page, 'seat confirmed');

      const mail = await newestMailTo(ana.email, (candidate) => candidate.subject.includes('Booking confirmed'));
      expect(mail.subject).toContain(item.title);
      expect(mail.text).toContain('41 Fig Street');

      // Already booked, also after a reload.
      await page.reload();
      await expect(card(page)).toContainText('Booked');
      // Nothing more to book; the one button is the way to cancel.
      await expect(card(page).getByRole('button')).toHaveText(['Cancel booking']);
    },
  );

  test.describe('refused', () => {
    test.use({ expectedHttpErrors: [401, 409] });

    test(
      'a second page that still offers the seat is told it is booked already',
      { tag: ['@US-18', '@AC-18.2', '@a11y'] },
      async ({ page, context, baseURL, expectAccessible }) => {
        const item = await createClass(baseURL!, { title: uniqueTitle('Coil vessels'), date: farDate() });
        const ana = await activeCustomer(baseURL!);
        await signInFromClass(page, item.id, ana.email);
        const second = await context.newPage();
        await second.goto(`/classes/${item.id}`);
        await book(second).click();
        await expect(second.getByRole('status').filter({ hasText: 'Your seat is confirmed' })).toBeVisible();

        await book(page).click();
        await expect(card(page).getByRole('status')).toContainText('You’re already booked for this class.');
        await expectAccessible();
        expect(await seatsLeft(baseURL!, item.id)).toBe(5);
      },
    );

    // AC-18.3 (CR-2): the sign-up is not finished, so there is no password yet.
    test(
      'someone who hasn’t finished signing up is told how to, and holds no booking',
      { tag: ['@US-18', '@AC-18.3', '@a11y'] },
      async ({ page, baseURL, expectAccessible }) => {
        const item = await createClass(baseURL!, { title: uniqueTitle('Pinch pots'), date: farDate() });
        const eve = await signedUpCustomer(baseURL!);
        await page.goto(`/classes/${item.id}`);
        await card(page).getByRole('link', { name: 'Sign in to book' }).click();
        await page.getByLabel('Email address').fill(eve.email);
        await page.getByLabel('Password', { exact: true }).fill(TEST_PASSWORD);
        await page.getByRole('button', { name: 'Sign in', exact: true }).click();
        await expect(page.getByRole('alert')).toContainText('Email or password is incorrect');
        await expect(page.getByRole('main')).toContainText(
          'Just signed up? Use the link in our email to choose a password.',
        );
        await expectAccessible();
        await page.getByRole('link', { name: 'Ask for a new link' }).click();
        await expect(page.getByRole('heading', { level: 1, name: 'Reset your password' })).toBeFocused();
        expect(await seatsLeft(baseURL!, item.id)).toBe(6);
      },
    );
  });

  test(
    'a double press books one seat and shows no error',
    { tag: ['@US-18', '@AC-18.7'] },
    async ({ page, baseURL }) => {
      const item = await createClass(baseURL!, { title: uniqueTitle('Glazing'), date: farDate() });
      const ana = await activeCustomer(baseURL!);
      await signInFromClass(page, item.id, ana.email);
      const sent: string[] = [];
      page.on('request', (request) => {
        if (request.method() === 'POST' && request.url().endsWith('/me/bookings')) sent.push(request.url());
      });
      await book(page).dblclick();
      await expect(card(page).getByRole('status')).toContainText('Your seat is confirmed');
      expect(sent).toHaveLength(1);
      expect(await seatsLeft(baseURL!, item.id)).toBe(5);
    },
  );

  test(
    'a booking that can’t be cancelled online is said so before it is confirmed',
    { tag: ['@US-18', '@AC-18.4', '@a11y'] },
    async ({ page, baseURL, expectAccessible }) => {
      const item = await createClass(baseURL!, { title: uniqueTitle('Tonight'), ...soon() });
      const ana = await activeCustomer(baseURL!);
      await signInFromClass(page, item.id, ana.email);
      await card(page).getByRole('button', { name: 'Book anyway' }).click();
      const question = page.getByRole('group', { name: `Book ${item.title} on ` });
      await expect(question).toBeFocused();
      await expect(question).toHaveAccessibleName(/can’t be cancelled online/);
      await expectAccessible();
      expect(await seatsLeft(baseURL!, item.id)).toBe(6);
      await card(page).getByRole('button', { name: 'Yes, book this seat' }).click();
      await expect(card(page).getByRole('status')).toContainText('Your seat is confirmed');
      expect(await seatsLeft(baseURL!, item.id)).toBe(5);
    },
  );

  test.describe('naming someone else', () => {
    test.use({ expectedHttpErrors: [400] });

    test(
      'a booking that names another customer is refused, and they hold none',
      { tag: ['@US-18', '@AC-18.8'] },
      async ({ baseURL }) => {
        const item = await createClass(baseURL!, { title: uniqueTitle('Pinch pots'), date: studioDateIn(60) });
        const ana = await activeCustomer(baseURL!);
        const ben = await activeCustomer(baseURL!, 'Ben Cole');
        const asAna = await signedInApi(baseURL!, ana.email, TEST_PASSWORD);
        const asBen = await signedInApi(baseURL!, ben.email, TEST_PASSWORD);
        try {
          const benId = ((await (await asBen.get('/api/v1/auth/me')).json()) as { id: string }).id;
          await post(asAna, '/me/bookings', { classId: item.id, customerId: benId }, 400);
          const state = await (await asBen.get(`/api/v1/me/class-states/${item.id}`)).json();
          expect(state.booking).toBeNull();
          expect(await mailCountTo(ben.email)).toBe(1); // the sign-up link only
        } finally {
          await asAna.dispose();
          await asBen.dispose();
        }
      },
    );
  });
});

test.describe('US-19 the last seat', () => {
  test.describe.configure({ timeout: 120_000 });

  test(
    'two customers press for the last seat at once: one gets it, the other is told it has just filled up',
    { tag: ['@US-19', '@AC-19.1', '@a11y'] },
    async ({ browser, baseURL, expectAccessible }) => {
      const item = await createClass(baseURL!, { title: uniqueTitle('Last seat'), date: farDate(), capacity: 1 });
      const pages = [
        await readyToBook(browser, baseURL!, item.id, await activeCustomer(baseURL!)),
        await readyToBook(browser, baseURL!, item.id, await activeCustomer(baseURL!, 'Ben Cole')),
      ];
      try {
        for (const each of pages) await expect(card(each)).toContainText('1 seat left of 1');
        await Promise.all(pages.map((each) => book(each).click()));
        const said = () => Promise.all(pages.map(async (each) => (await card(each).innerText()).replace(/\s+/g, ' ')));
        await expect
          .poll(async () => (await said()).filter((text) => /your seat is confirmed/i.test(text)).length)
          .toBe(1);
        await expect
          .poll(async () => (await said()).filter((text) => text.includes('This class has just filled up.')).length)
          .toBe(1);
        for (const each of pages) await expectAccessible(each);
        expect(await seatsLeft(baseURL!, item.id)).toBe(0);
      } finally {
        for (const each of pages) await each.context().close();
      }
    },
  );
});
