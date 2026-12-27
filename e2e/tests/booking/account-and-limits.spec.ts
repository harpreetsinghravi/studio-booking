import type { Page } from '@playwright/test';
import { TEST_PASSWORD, createClass, farDate, post, signedInApi, uniqueTitle } from '../../support/api';
import { activeCustomer, type Customer } from '../../support/customers';
import { expect, test } from '../../fixtures';

// The account check (ADR-009) and the limits on booking and joining (AC-18.10, AC-26.10) against the real API. The
// boundaries at the second and the 20 an hour are backend tests. Every customer here is this test's own, so that no
// other test comes near a limit.

const card = (page: Page) => page.getByRole('complementary');

async function signIn(page: Page, email: string): Promise<void> {
  await page.goto('/sign-in');
  await page.getByLabel('Email address').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(TEST_PASSWORD);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'My bookings' })).toBeVisible();
}

/** A new session of this customer, to set things up and to read what the server holds. */
async function asCustomer<T>(
  baseURL: string,
  who: Customer,
  run: (api: Awaited<ReturnType<typeof signedInApi>>) => Promise<T>,
): Promise<T> {
  const api = await signedInApi(baseURL, who.email, TEST_PASSWORD);
  try {
    return await run(api);
  } finally {
    await api.dispose();
  }
}

/** One change as this customer; answers the id of what it made or changed. */
const send = (baseURL: string, who: Customer, path: string, data: object = {}) =>
  asCustomer(baseURL, who, async (api) => {
    const response = await post(api, path, data);
    expect(response.ok(), await response.text()).toBe(true);
    return ((await response.json()) as { id: string }).id;
  });

const stateOf = (baseURL: string, who: Customer, classId: string) =>
  asCustomer(baseURL, who, async (api) => {
    const response = await api.get(`/api/v1/me/class-states/${classId}`);
    return (await response.json()) as { booking: unknown; waitlistEntry: unknown };
  });

/**
 * Another tab of this browser signs `who` in: the cookies are the browser's, and the page that is open hasn't looked
 * since. Done between the page's last look and its request, which is where only the server can tell (ADR-009).
 */
async function signInElsewhere(page: Page, who: Customer): Promise<void> {
  await post(page.context().request, '/auth/login', { email: who.email, password: TEST_PASSWORD }, 200);
}

test.describe('the account check', () => {
  test.describe.configure({ timeout: 180_000 });
  test.use({ expectedHttpErrors: [409] });

  for (const action of [
    { name: 'booking', seats: 6, button: 'Book a seat', path: '/me/bookings', said: 'You haven’t been booked.' },
    {
      name: 'joining a waitlist',
      seats: 1,
      button: 'Join the waitlist',
      path: '/me/waitlist-entries',
      said: 'Nothing was changed.',
    },
  ]) {
    test(
      `${action.name} on a page that shows one person while another is signed in does nothing for either`,
      { tag: ['@US-18', '@US-26', '@AC-18.8', '@a11y'] },
      async ({ page, baseURL, expectAccessible }) => {
        const item = await createClass(baseURL!, {
          title: uniqueTitle('Pinch pots'),
          date: farDate(),
          capacity: action.seats,
        });
        if (action.seats === 1) {
          const cara = await activeCustomer(baseURL!, 'Cara Diaz');
          await send(baseURL!, cara, '/me/bookings', { classId: item.id });
        }
        const ana = await activeCustomer(baseURL!);
        const ben = await activeCustomer(baseURL!, 'Ben Cole');
        await signIn(page, ana.email);
        await page.goto(`/classes/${item.id}`);
        const button = card(page).getByRole('button', { name: action.button });
        await expect(button).toBeVisible();
        // The class read after the press is the page's last request before the change itself.
        await page.route(
          `**/api/v1/classes/${item.id}`,
          async (route) => {
            await signInElsewhere(page, ben);
            await route.continue();
          },
          { times: 1 },
        );
        const refused = page.waitForResponse(
          (response) => response.request().method() === 'POST' && response.url().endsWith(`/api/v1${action.path}`),
        );
        await button.click();
        const response = await refused;
        expect(response.status()).toBe(409);
        expect((await response.json()).type).toMatch(/different-account$/);
        await expect(card(page).getByRole('alert')).toContainText(action.said);
        await expect(card(page).getByRole('alert')).toContainText('You’re now signed in as Ben Cole.');
        await expectAccessible();
        for (const who of [ana, ben]) {
          expect(await stateOf(baseURL!, who, item.id)).toMatchObject({ booking: null, waitlistEntry: null });
        }
      },
    );
  }

  test(
    'cancelling is refused the same way, not as "not found", and the booking stays',
    { tag: ['@US-21', '@AC-21.4', '@a11y'] },
    async ({ page, baseURL, expectAccessible }) => {
      const item = await createClass(baseURL!, { title: uniqueTitle('Pinch pots'), date: farDate() });
      const ana = await activeCustomer(baseURL!);
      const ben = await activeCustomer(baseURL!, 'Ben Cole');
      await send(baseURL!, ana, '/me/bookings', { classId: item.id });
      await signIn(page, ana.email);
      await page.goto(`/classes/${item.id}`);
      await card(page).getByRole('button', { name: 'Cancel booking' }).click();
      // The booking is read once more before it is cancelled: as Ana, and then another tab signs Ben in.
      await page.route(
        '**/api/v1/me/bookings/*',
        async (route) => {
          const read = await route.fetch();
          await signInElsewhere(page, ben);
          await route.fulfill({ response: read });
        },
        { times: 1 },
      );
      const refused = page.waitForResponse((response) => response.url().endsWith('/cancel'));
      await page.getByRole('dialog').getByRole('button', { name: 'Cancel booking' }).click();
      expect((await refused).status()).toBe(409);
      await expect(card(page).getByRole('alert')).toContainText('Nothing was cancelled.');
      await expectAccessible();
      expect((await stateOf(baseURL!, ana, item.id)).booking).toMatchObject({ status: 'CONFIRMED' });
    },
  );
});

test.describe('the limits', () => {
  test.describe.configure({ timeout: 180_000 });
  test.use({ expectedHttpErrors: [429] });

  test(
    'a sixth booking of one class within 24 hours is refused, with when to try again and the phone',
    { tag: ['@US-18', '@AC-18.10', '@a11y'] },
    async ({ page, baseURL, expectAccessible }) => {
      const item = await createClass(baseURL!, { title: uniqueTitle('Pinch pots'), date: farDate() });
      const ana = await activeCustomer(baseURL!);
      await asCustomer(baseURL!, ana, async (api) => {
        for (let round = 0; round < 5; round++) {
          const booked = await post(api, '/me/bookings', { classId: item.id }, 201);
          await post(api, `/me/bookings/${((await booked.json()) as { id: string }).id}/cancel`, {}, 200);
        }
      });
      await signIn(page, ana.email);
      await page.goto(`/classes/${item.id}`);
      await card(page).getByRole('button', { name: 'Book a seat' }).click();
      await expect(card(page).getByRole('alert')).toContainText(
        /You’ve booked very often in a short time, so your seat wasn’t booked\. Try again in about 24 hours, or\s+call \(\d{3}\) \d{3}-\d{4}\./,
      );
      await expectAccessible();
      expect((await stateOf(baseURL!, ana, item.id)).booking).toBeNull();
    },
  );

  test(
    'a sixth join of one waitlist within 24 hours is refused the same way',
    { tag: ['@US-26', '@AC-26.10', '@a11y'] },
    async ({ page, baseURL, expectAccessible }) => {
      const item = await createClass(baseURL!, { title: uniqueTitle('Pinch pots'), date: farDate(), capacity: 1 });
      const cara = await activeCustomer(baseURL!, 'Cara Diaz');
      await send(baseURL!, cara, '/me/bookings', { classId: item.id });
      const ana = await activeCustomer(baseURL!);
      await asCustomer(baseURL!, ana, async (api) => {
        for (let round = 0; round < 5; round++) {
          const joined = await post(api, '/me/waitlist-entries', { classId: item.id }, 201);
          await post(api, `/me/waitlist-entries/${((await joined.json()) as { id: string }).id}/leave`, {}, 200);
        }
      });
      await signIn(page, ana.email);
      await page.goto(`/classes/${item.id}`);
      await card(page).getByRole('button', { name: 'Join the waitlist' }).click();
      await expect(card(page).getByRole('alert')).toContainText(
        /so you’re not on this one\. Try again in about 24 hours, or\s+call \(\d{3}\) \d{3}-\d{4}\./,
      );
      await expectAccessible();
      expect((await stateOf(baseURL!, ana, item.id)).waitlistEntry).toBeNull();
    },
  );
});
