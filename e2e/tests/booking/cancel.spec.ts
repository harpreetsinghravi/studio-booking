import type { Page } from '@playwright/test';
import { TEST_PASSWORD, createClass, farDate, post, signedInApi, uniqueTitle } from '../../support/api';
import { activeCustomer, type Customer } from '../../support/customers';
import { newestMailTo } from '../../support/mailpit';
import { ADMIN_STATE, expect, test } from '../../fixtures';

// US-20 to US-23 against the real API. The boundaries at the second (AC-21.1..21.3, 23.2) are backend tests; the states
// around them are in cancel-states.spec.ts and roster-states.spec.ts.

/** Books through the API, as the class page does. */
async function book(baseURL: string, classId: string, who: Customer): Promise<string> {
  const api = await signedInApi(baseURL, who.email, TEST_PASSWORD);
  try {
    const response = await post(api, '/me/bookings', { classId }, 201);
    return ((await response.json()) as { id: string }).id;
  } finally {
    await api.dispose();
  }
}

async function signIn(page: Page, email: string): Promise<void> {
  await page.goto('/sign-in');
  await page.getByLabel('Email address').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(TEST_PASSWORD);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'My bookings' })).toBeVisible();
}

test.describe('US-21 cancel a booking', () => {
  test.describe.configure({ timeout: 120_000 });

  test(
    'a customer cancels from My bookings: the seat is free, the email goes, and it can be booked again',
    { tag: ['@US-21', '@AC-21.1', '@AC-21.5', '@a11y', '@smoke'] },
    async ({ page, baseURL, expectAccessible }) => {
      const item = await createClass(baseURL!, { title: uniqueTitle('Pinch pots'), date: farDate() });
      const ana = await activeCustomer(baseURL!);
      await book(baseURL!, item.id, ana);
      await signIn(page, ana.email);
      await page.getByRole('button', { name: new RegExp(`^Cancel booking: ${item.title}`) }).click();
      await page.getByRole('dialog').getByRole('button', { name: 'Cancel booking' }).click();
      await expect(page.getByRole('group', { name: /Booking cancelled/ })).toBeFocused();
      await expect(page.getByRole('listitem').filter({ hasText: item.title })).toContainText('Cancelled by you');
      await expectAccessible();
      await newestMailTo(ana.email, (mail) => /cancel/i.test(mail.subject));

      await page.goto(`/classes/${item.id}`);
      const card = page.getByRole('complementary');
      await expect(card).toContainText('6 seats left of 6');
      await card.getByRole('button', { name: 'Book a seat' }).click();
      await expect(card.getByRole('status')).toContainText('Your seat is confirmed');
    },
  );

  test.describe('somebody else’s booking', () => {
    test.use({ expectedHttpErrors: [403, 404] });

    test(
      'another customer’s id answers "Not found" with no detail, and a customer is refused the staff operations',
      { tag: ['@US-20', '@US-21', '@US-22', '@US-23', '@AC-20.4', '@AC-21.4', '@AC-22.3', '@AC-23.3'] },
      async ({ baseURL }) => {
        const item = await createClass(baseURL!, { title: uniqueTitle('Pinch pots'), date: farDate() });
        const ana = await activeCustomer(baseURL!);
        const ben = await activeCustomer(baseURL!, 'Ben Cole');
        const bens = await book(baseURL!, item.id, ben);
        const asAna = await signedInApi(baseURL!, ana.email, TEST_PASSWORD);
        const asBen = await signedInApi(baseURL!, ben.email, TEST_PASSWORD);
        try {
          const read = await asAna.get(`/api/v1/me/bookings/${bens}`);
          expect(read.status()).toBe(404);
          expect(await read.text()).not.toContain(item.title);
          await post(asAna, `/me/bookings/${bens}/cancel`, {}, 404);
          await post(asAna, `/staff/bookings/${bens}/cancel`, {}, 403);
          const roster = await asAna.get(`/api/v1/staff/classes/${item.id}/roster`);
          expect(roster.status()).toBe(403);
          expect(await roster.text()).not.toContain('Ben');
          const kept = await (await asBen.get(`/api/v1/me/bookings/${bens}`)).json();
          expect(kept.status).toBe('CONFIRMED');
        } finally {
          await asAna.dispose();
          await asBen.dispose();
        }
      },
    );
  });
});

test.describe('US-22 and US-23 the roster', () => {
  test.describe.configure({ timeout: 120_000 });
  test.use({ storageState: ADMIN_STATE });

  test(
    'staff see who is booked and cancel for one of them; the customer is emailed',
    { tag: ['@US-22', '@US-23', '@AC-22.1', '@AC-23.1', '@a11y', '@smoke'] },
    async ({ page, baseURL, expectAccessible }) => {
      const item = await createClass(baseURL!, { title: uniqueTitle('Pinch pots'), date: farDate() });
      const ana = await activeCustomer(baseURL!);
      await book(baseURL!, item.id, ana);
      await page.goto(`/office/classes/${item.id}`);
      await expect(page.getByRole('main')).toContainText('1 / 6 booked');
      // A table row at a desk, a card on a phone, where cancelling is behind "More".
      const booked = page.getByRole('row').or(page.getByRole('listitem')).filter({ hasText: 'Ana Ruiz' });
      await expect(booked).toContainText(ana.email);
      await expectAccessible();
      const more = booked.getByText('More');
      if (await more.isVisible()) await more.click();
      await page.getByRole('button', { name: 'Cancel booking: Ana Ruiz' }).click();
      await page.getByRole('dialog').getByRole('button', { name: 'Cancel booking' }).click();
      await expect(page.getByRole('group', { name: /Booking cancelled/ })).toBeFocused();
      await expect(page.getByRole('main')).toContainText('No one has booked yet');
      await newestMailTo(ana.email, (mail) => /cancel/i.test(mail.subject));
    },
  );

  test(
    'the back office navigation has no customers link, and the class list no export button',
    { tag: ['@US-22', '@AC-22.4'] },
    async ({ page }) => {
      await page.goto('/office/classes');
      const nav = page.getByRole('navigation', { name: 'Back office' });
      await expect(nav).toBeVisible();
      await expect(nav.getByRole('link', { name: /customer/i })).toHaveCount(0);
      await expect(page.getByRole('button', { name: /export|download/i })).toHaveCount(0);
    },
  );
});
