import type { Page } from '@playwright/test';
import { expect, test } from '../fixtures';

test.beforeEach(({ page }) => page.clock.setFixedTime(new Date('2027-01-04T15:00:00Z')));

/** A signed-in customer on the class page of the stubs, with no booking yet. */
async function signedIn(page: Page): Promise<void> {
  await page.route('**/api/v1/auth/me', (route) =>
    route.fulfill({
      json: { id: 'u1', name: 'Ana Ruiz', email: 'ana@example.com', role: 'CUSTOMER', status: 'ACTIVE' },
    }),
  );
  await page.route('**/api/v1/me/class-states/c1', (route) =>
    route.fulfill({ json: { classId: 'c1', booking: null, waitlistEntry: null } }),
  );
}

const book = (page: Page) => page.getByRole('button', { name: 'Book a seat' });

test('booking a seat: what it costs to cancel, the button, and that it is confirmed', async ({ page, listening }) => {
  await signedIn(page);
  await page.route('**/api/v1/me/bookings', (route) =>
    route.fulfill({
      status: 201,
      json: {
        id: 'b1',
        classInfo: {
          id: 'c1',
          title: 'Wheel throwing basics',
          startAt: '2027-01-12T23:30:00Z',
          endAt: '2027-01-13T01:30:00Z',
          teacherName: 'Mira Chen',
          promotionCutoff: '2027-01-12T21:30:00Z',
          status: 'SCHEDULED',
        },
        status: 'CONFIRMED',
        source: 'SELF',
        bookedAt: '2027-01-04T15:00:00Z',
        cancelBy: '2027-01-11T23:30:00Z',
        cancellableOnline: true,
      },
    }),
  );
  await listening.open('/classes/c1', 'Wheel throwing basics');
  const before = await listening.readTo(/Book a seat, button|button, Book a seat/);
  expect(before).toMatch(/you can cancel online until/i);
  const said = await listening.heard(() => book(page).click());
  expect(said).toMatch(/Your seat is confirmed/i);
  expect(said).toMatch(/ana at example/i);
});

test('a refused booking says why', async ({ page, listening }) => {
  await signedIn(page);
  await page.route('**/api/v1/me/bookings', (route) =>
    route.fulfill({
      status: 409,
      contentType: 'application/problem+json',
      json: { type: 'x/class-full', title: 'x', status: 409 },
    }),
  );
  await listening.open('/classes/c1', 'Wheel throwing basics');
  const said = await listening.heard(() => book(page).click());
  expect(said).toMatch(/Class full/);
  expect(said).toMatch(/This class has just filled up/);
});

test('a late booking: the question says that it can’t be cancelled online', async ({ page, listening }) => {
  await signedIn(page);
  // The cut-off passes while the page is open: the first read still allows cancelling, the next one doesn't.
  let reads = 0;
  await page.route('**/api/v1/classes/c1', async (route) => {
    const response = await route.fetch();
    await route.fulfill({
      response,
      json: { ...(await response.json()), cancellableOnlineIfBookedNow: reads++ === 0 },
    });
  });
  await listening.open('/classes/c1', 'Wheel throwing basics');
  const said = await listening.heard(() => book(page).click());
  expect(said).toMatch(/Book Wheel throwing basics on/);
  expect(said).toMatch(/can.t be cancelled online/i);
});
