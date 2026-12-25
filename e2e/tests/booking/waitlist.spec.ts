import type { Page } from '@playwright/test';
import { TEST_PASSWORD, createClass, farDate, post, signedInApi, uniqueTitle } from '../../support/api';
import { activeCustomer, type Customer } from '../../support/customers';
import { listedClass } from '../../support/class-list';
import { newestMailTo } from '../../support/mailpit';
import { ADMIN_STATE, expect, test } from '../../fixtures';

// US-26 to US-28 against the real API: real places in a real line, and promotions made by real cancellations. The
// boundaries at the second (AC-26.4, 26.5, 26.9, 28.3 to 28.8) are backend tests.

/** A class with one seat, taken by Cara. */
async function fullClassOf(baseURL: string) {
  const item = await createClass(baseURL, { title: uniqueTitle('Pinch pots'), date: farDate(), capacity: 1 });
  const cara = await activeCustomer(baseURL, 'Cara Diaz');
  const booking = await send(baseURL, cara, '/me/bookings', { classId: item.id });
  return { ...item, cara, booking };
}

/** One request as this customer; answers the id of what it made or changed. */
async function send(baseURL: string, who: Customer, path: string, data: object = {}, expected?: number) {
  const api = await signedInApi(baseURL, who.email, TEST_PASSWORD);
  try {
    const response = await post(api, path, data);
    expect(response.status(), await response.text()).toBe(expected ?? (path.endsWith('cancel') ? 200 : 201));
    return ((await response.json()) as { id?: string }).id ?? '';
  } finally {
    await api.dispose();
  }
}

async function signIn(page: Page, email: string): Promise<void> {
  await page.context().clearCookies();
  await page.goto('/sign-in');
  await page.getByLabel('Email address').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(TEST_PASSWORD);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'My bookings' })).toBeVisible();
}

const card = (page: Page) => page.getByRole('complementary');
const join = (page: Page) => card(page).getByRole('button', { name: 'Join the waitlist' });
const row = (page: Page, title: string) => page.getByRole('main').getByRole('listitem').filter({ hasText: title });

test.describe('the waitlist', () => {
  test.describe.configure({ timeout: 180_000 });

  test(
    'two join in order, the first leaves and rejoins behind, and a cancellation gives the next one the seat',
    { tag: ['@US-26', '@US-27', '@US-28', '@AC-26.1', '@AC-26.2', '@AC-27.1', '@AC-27.2', '@AC-28.1', '@a11y'] },
    async ({ page, baseURL, expectAccessible }) => {
      const item = await fullClassOf(baseURL!);
      const ana = await activeCustomer(baseURL!);
      const ben = await activeCustomer(baseURL!, 'Ben Cole');

      await signIn(page, ana.email);
      await page.goto(`/classes/${item.id}`);
      await join(page).click();
      await expect(card(page).getByRole('status')).toContainText('You’re number 1 on the waitlist');
      await expectAccessible();

      await signIn(page, ben.email);
      await page.goto(`/classes/${item.id}`);
      await join(page).click();
      await expect(card(page).getByRole('status')).toContainText('You’re number 2 on the waitlist');

      await signIn(page, ana.email);
      await expect(row(page, item.title)).toContainText('Number 1 on the waitlist');
      await page.getByRole('button', { name: new RegExp(`^Leave waitlist: ${item.title}`) }).click();
      await page.getByRole('dialog').getByRole('button', { name: 'Leave waitlist' }).click();
      await expect(page.getByRole('group', { name: /You left the waitlist/ })).toBeFocused();
      await expect(row(page, item.title).last()).toContainText('Left the waitlist');
      await expectAccessible();

      await signIn(page, ben.email);
      await page.goto(`/classes/${item.id}`);
      await expect(card(page)).toContainText('Number 1 on the waitlist');

      await signIn(page, ana.email);
      await page.goto(`/classes/${item.id}`);
      await join(page).click();
      await expect(card(page).getByRole('status')).toContainText('You’re number 2 on the waitlist');

      await send(baseURL!, item.cara, `/me/bookings/${item.booking}/cancel`);
      const mail = await newestMailTo(ben.email, (each) => each.subject.startsWith('You have a seat'));
      expect(mail.text).toContain('Cancel online until');

      await signIn(page, ben.email);
      await expect(row(page, item.title)).toContainText('You have a seat from the waitlist.');
      await expect(row(page, item.title)).toContainText('Booked');
      await expect(row(page, item.title).getByRole('button', { name: /Cancel booking/ })).toBeVisible();
      await expectAccessible();

      await signIn(page, ana.email);
      await expect(row(page, item.title).first()).toContainText('Number 1 on the waitlist');
      await page.goto(`/classes/${item.id}`);
      await expect(card(page)).toContainText('Full');
    },
  );

  test(
    'from the schedule: a visitor is sent to sign in, comes back to the class and joins',
    { tag: ['@US-09', '@US-26', '@AC-09.2', '@AC-26.7', '@a11y', '@smoke'] },
    async ({ page, baseURL, expectAccessible }) => {
      const item = await fullClassOf(baseURL!);
      const ana = await activeCustomer(baseURL!);
      await page.goto('/');
      // Far ahead: the list is paged until it shows.
      const listed = row(page, item.title);
      const more = page.getByRole('button', { name: 'Show more classes' });
      await expect(page.getByRole('main').getByRole('listitem').first()).toBeVisible();
      while ((await listed.count()) === 0) {
        const before = await page.getByRole('main').getByRole('listitem').count();
        await more.click();
        await expect.poll(() => page.getByRole('main').getByRole('listitem').count()).toBeGreaterThan(before);
      }
      await expect(listed).toContainText('Full');
      await expect(listed).toContainText('Waitlist open until');
      await expectAccessible();
      await listed.getByRole('link', { name: /^Join the waitlist/ }).click();
      await card(page).getByRole('link', { name: 'Sign in to join the waitlist' }).click();
      await page.getByLabel('Email address').fill(ana.email);
      await page.getByLabel('Password', { exact: true }).fill(TEST_PASSWORD);
      await page.getByRole('button', { name: 'Sign in', exact: true }).click();
      await join(page).click();
      await expect(card(page).getByRole('status')).toContainText('You’re number 1 on the waitlist');
    },
  );

  test.describe('refused by the server', () => {
    test.use({ expectedHttpErrors: [409] });

    test(
      'a seat that came free is offered for booking instead',
      { tag: ['@US-26', '@AC-26.3'] },
      async ({ page, baseURL }) => {
        const item = await fullClassOf(baseURL!);
        const ana = await activeCustomer(baseURL!);
        await signIn(page, ana.email);
        await page.goto(`/classes/${item.id}`);
        await expect(join(page)).toBeVisible();
        await send(baseURL!, item.cara, `/me/bookings/${item.booking}/cancel`);
        await join(page).click();
        await expect(card(page).getByRole('status')).toContainText('A seat has just come free');
        await card(page).getByRole('button', { name: 'Book a seat' }).click();
        await expect(card(page).getByRole('status')).toContainText('Your seat is confirmed');
      },
    );

    test(
      'a seat taken meanwhile is followed by the offer of the waitlist',
      { tag: ['@US-19', '@US-26', '@AC-19.2'] },
      async ({ page, baseURL }) => {
        const item = await createClass(baseURL!, { title: uniqueTitle('Pinch pots'), date: farDate(), capacity: 1 });
        const ana = await activeCustomer(baseURL!);
        const cara = await activeCustomer(baseURL!, 'Cara Diaz');
        await signIn(page, ana.email);
        await page.goto(`/classes/${item.id}`);
        await expect(card(page).getByRole('button', { name: 'Book a seat' })).toBeVisible();
        await send(baseURL!, cara, '/me/bookings', { classId: item.id });
        await card(page).getByRole('button', { name: 'Book a seat' }).click();
        await expect(card(page).getByRole('alert')).toContainText('This class has just filled up.');
        await join(page).click();
        await expect(card(page).getByRole('status')).toContainText('You’re number 1 on the waitlist');
      },
    );
  });

  test(
    'a place is the customer’s own: another can’t read or leave it, or join for somebody else',
    { tag: ['@US-26', '@US-27', '@AC-26.8', '@AC-27.3'] },
    async ({ baseURL }) => {
      const item = await fullClassOf(baseURL!);
      const ana = await activeCustomer(baseURL!);
      const ben = await activeCustomer(baseURL!, 'Ben Cole');
      const bens = await send(baseURL!, ben, '/me/waitlist-entries', { classId: item.id });
      await send(baseURL!, ana, '/me/waitlist-entries', { classId: item.id, customerId: bens }, 400);
      const asAna = await signedInApi(baseURL!, ana.email, TEST_PASSWORD);
      const asBen = await signedInApi(baseURL!, ben.email, TEST_PASSWORD);
      try {
        expect((await asAna.get(`/api/v1/me/waitlist-entries/${bens}`)).status()).toBe(404);
        await post(asAna, `/me/waitlist-entries/${bens}/leave`, {}, 404);
        const kept = await (await asBen.get(`/api/v1/me/waitlist-entries/${bens}`)).json();
        expect(kept.status).toBe('WAITING');
      } finally {
        await asAna.dispose();
        await asBen.dispose();
      }
    },
  );

  test.describe('staff', () => {
    test.use({ storageState: ADMIN_STATE });

    test(
      'cancelling for a customer says the seat goes to the waitlist, and it does',
      { tag: ['@US-23', '@US-28', '@AC-23.1'] },
      async ({ page, baseURL }) => {
        const item = await fullClassOf(baseURL!);
        const ana = await activeCustomer(baseURL!);
        await send(baseURL!, ana, '/me/waitlist-entries', { classId: item.id });
        await page.goto('/office/classes');
        const listed = await listedClass(page, item.title);
        // The table has the number in its own column, the cards say it: never the date's or the capacity's "1".
        await expect(
          listed.getByText('1 waiting').or(listed.locator('.mat-column-waiting').filter({ hasText: /^\s*1\s*$/ })),
        ).toBeVisible();
        await page.goto(`/office/classes/${item.id}`);
        const booked = page.getByRole('row').or(page.getByRole('listitem')).filter({ hasText: 'Cara Diaz' });
        const more = booked.getByText('More');
        await expect(booked).toBeVisible();
        if (await more.isVisible()) await more.click();
        await page.getByRole('button', { name: 'Cancel booking: Cara Diaz' }).click();
        await expect(page.getByRole('dialog')).toContainText(
          'Cara will be emailed and the seat goes to the next person on the waitlist.',
        );
        await page.getByRole('dialog').getByRole('button', { name: 'Cancel booking' }).click();
        await expect(page.getByRole('group', { name: /Booking cancelled/ })).toBeFocused();
        await expect(page.getByRole('main')).toContainText('Ana Ruiz');
        await newestMailTo(ana.email, (each) => each.subject.startsWith('You have a seat'));
      },
    );
  });
});
