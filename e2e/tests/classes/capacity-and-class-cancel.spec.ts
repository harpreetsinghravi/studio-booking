import type { Page } from '@playwright/test';
import {
  ADMIN_STATE,
  TEST_PASSWORD,
  adminApi,
  createClass,
  farDate,
  post,
  signedInApi,
  uniqueTitle,
} from '../../support/api';
import { activeCustomer, type Customer } from '../../support/customers';
import { newestMailTo } from '../../support/mailpit';
import { expect, test } from '../../fixtures';

// US-30 and US-31 against the real API: real bookings and a real line, moved by what staff do in the back office. The
// numbers are smaller than the criteria's (8 of 8 with 3 waiting): the rule is the same, and each customer is real.

test.use({ storageState: ADMIN_STATE });

/** One request as this customer; answers the id of what it made. */
async function send(baseURL: string, who: Customer, path: string, data: object): Promise<string> {
  const api = await signedInApi(baseURL, who.email, TEST_PASSWORD);
  try {
    const response = await post(api, path, data, 201);
    return ((await response.json()) as { id: string }).id;
  } finally {
    await api.dispose();
  }
}

/** A booking or a waitlist entry as its owner reads it. */
async function read(baseURL: string, who: Customer, path: string): Promise<{ status: string; position?: number }> {
  const api = await signedInApi(baseURL, who.email, TEST_PASSWORD);
  try {
    const response = await api.get(`/api/v1${path}`);
    expect(response.status(), await response.text()).toBe(200);
    return (await response.json()) as { status: string; position?: number };
  } finally {
    await api.dispose();
  }
}

/** A class of `capacity` seats, all booked, with `waiting` people in line in that order. */
async function fullClass(baseURL: string, capacity: number, waiting: number) {
  const item = await createClass(baseURL, { title: uniqueTitle('Pinch pots'), date: farDate(), capacity });
  const customers = await Promise.all(
    Array.from({ length: capacity + waiting }, (_, index) => activeCustomer(baseURL, `Customer ${index + 1}`)),
  );
  const booked = customers.slice(0, capacity);
  const queued = customers.slice(capacity);
  const bookings: string[] = [];
  for (const who of booked) bookings.push(await send(baseURL, who, '/me/bookings', { classId: item.id }));
  const entries: string[] = [];
  for (const who of queued) entries.push(await send(baseURL, who, '/me/waitlist-entries', { classId: item.id }));
  return { ...item, booked, queued, bookings, entries };
}

async function setCapacity(page: Page, id: string, title: string, capacity: number): Promise<void> {
  await page.goto(`/office/classes/${id}/edit`);
  await expect(page.getByRole('main').getByLabel('Title')).toHaveValue(title);
  await page.getByRole('main').getByLabel('Capacity').fill(String(capacity));
  await page.getByRole('button', { name: 'Save changes' }).click();
}

test.describe('US-30 and US-31 on a full class', () => {
  test.describe.configure({ timeout: 240_000 });

  test(
    'raising the capacity gives the first in line the new seats, emails them and leaves the rest in line',
    { tag: ['@US-30', '@AC-30.1', '@a11y'] },
    async ({ page, baseURL, expectAccessible }) => {
      const item = await fullClass(baseURL!, 1, 3);
      await setCapacity(page, item.id, item.title, 3);
      await expect(page.getByText('Capacity saved. 3 booked, 1 waiting.').first()).toBeVisible();
      await expect(page).toHaveURL(new RegExp(`/office/classes/${item.id}$`));
      const [first, second, third] = item.queued;
      for (const promoted of [first, second]) {
        await expect(page.getByRole('main')).toContainText(promoted.name);
        await newestMailTo(promoted.email, (mail) => mail.subject.startsWith('You have a seat'));
      }
      expect(await read(baseURL!, third, `/me/waitlist-entries/${item.entries[2]}`)).toMatchObject({
        status: 'WAITING',
        position: 1,
      });
      await expectAccessible();
    },
  );

  test.describe('refused by the server', () => {
    test.use({ expectedHttpErrors: [422] });

    test(
      'a capacity below the number booked is refused, with the lowest allowed',
      { tag: ['@US-30', '@AC-30.2', '@a11y'] },
      async ({ page, baseURL, expectAccessible }) => {
        const item = await fullClass(baseURL!, 2, 0);
        await setCapacity(page, item.id, item.title, 1);
        await expect(page.getByRole('alert').filter({ hasText: 'There is a problem' })).toContainText(
          'Capacity: 2 people are booked. Lowest allowed: 2',
        );
        await expect(page.getByRole('main').getByLabel('Capacity')).toHaveAttribute('aria-invalid', 'true');
        await expectAccessible();
      },
    );
  });

  test(
    'cancelling it ends every booking and place as cancelled by the studio, and emails each person',
    { tag: ['@US-31', '@AC-31.1', '@a11y'] },
    async ({ page, baseURL, expectAccessible }) => {
      const item = await fullClass(baseURL!, 2, 1);
      await page.goto(`/office/classes/${item.id}`);
      // Two booked and one waiting, each counted on its own: the sum alone would not show the two swapped.
      await expect(page.getByRole('heading', { name: 'Booked (2)' })).toBeVisible();
      await expect(page.getByRole('term').filter({ hasText: 'Waiting' }).locator('+ dd')).toHaveText('1');
      await page.getByRole('button', { name: 'Cancel class', exact: true }).click();
      const dialog = page.getByRole('dialog', { name: `Cancel ${item.title}?` });
      await expect(dialog).toContainText('2 booked and 1 waiting people will be emailed.');
      await expectAccessible();
      // A click in the first moment of a question does nothing (the second half of a double click).
      await expect(page.locator('app-cancel-class-dialog')).not.toHaveClass(/(^| )opening( |$)/);
      await dialog.getByRole('button', { name: 'Cancel class' }).click();
      const outcome = page.getByRole('group', { name: /Class cancelled/ });
      await expect(outcome).toContainText(`${item.title} is cancelled. 3 people were emailed.`);
      await expect(page.getByRole('heading', { name: 'Booked when the class was cancelled (2)' })).toBeVisible();
      for (const [index, who] of item.booked.entries()) {
        const booking = await read(baseURL!, who, `/me/bookings/${item.bookings[index]}`);
        expect(booking.status).toBe('CANCELLED_BY_STUDIO');
      }
      const entry = await read(baseURL!, item.queued[0], `/me/waitlist-entries/${item.entries[0]}`);
      expect(entry.status).toBe('CANCELLED_BY_STUDIO');
      for (const who of [...item.booked, ...item.queued]) {
        await newestMailTo(who.email, (mail) => mail.subject.startsWith('Class cancelled'));
      }
      await expectAccessible();
    },
  );

  test(
    'the roster of the cancelled class shows who was booked then, not who had cancelled, and only to staff',
    { tag: ['@US-31', '@AC-31.5', '@a11y'] },
    async ({ page, baseURL, expectAccessible }) => {
      const item = await createClass(baseURL!, { title: uniqueTitle('Pinch pots'), date: farDate() });
      const ana = await activeCustomer(baseURL!, 'Ana Ruiz');
      const ben = await activeCustomer(baseURL!, 'Ben Okafor');
      const cara = await activeCustomer(baseURL!, 'Cara Diaz');
      for (const who of [ana, ben]) await send(baseURL!, who, '/me/bookings', { classId: item.id });
      const caras = await send(baseURL!, cara, '/me/bookings', { classId: item.id });
      const asCara = await signedInApi(baseURL!, cara.email, TEST_PASSWORD);
      const admin = await adminApi(baseURL!);
      try {
        await post(asCara, `/me/bookings/${caras}/cancel`, {}, 200);
        await post(admin, `/staff/classes/${item.id}/cancel`, {}, 200);
      } finally {
        await asCara.dispose();
        await admin.dispose();
      }
      await page.goto(`/office/classes/${item.id}`);
      await expect(page.getByRole('heading', { name: 'Booked when the class was cancelled (2)' })).toBeVisible();
      const main = page.getByRole('main');
      for (const who of [ana, ben]) {
        await expect(main).toContainText(who.name);
        await expect(main.getByRole('link', { name: who.email })).toBeVisible();
      }
      await expect(main).not.toContainText(cara.name);
      await expect(page.getByRole('term').filter({ hasText: /Seats|Waiting/ })).toHaveCount(0);
      await expectAccessible();
      const asAna = await signedInApi(baseURL!, ana.email, TEST_PASSWORD);
      try {
        const refused = await asAna.get(`/api/v1/staff/classes/${item.id}/roster`);
        expect(refused.status()).toBe(403);
        expect(await refused.text()).not.toContain(ben.name);
      } finally {
        await asAna.dispose();
      }
    },
  );
});
