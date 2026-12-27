import type { Page } from '@playwright/test';
import { expect, test } from '../fixtures';

test.beforeEach(({ page }) => page.clock.setFixedTime(new Date('2027-01-04T15:00:00Z')));

const booking = {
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
};
const cancelled = { ...booking, status: 'CANCELLED_BY_CUSTOMER', cancellableOnline: false };
const item = (mine: typeof booking) => ({
  kind: 'BOOKING',
  id: mine.id,
  classInfo: mine.classInfo,
  sortAt: mine.classInfo.startAt,
  booking: mine,
});

/** A signed-in customer with one booking coming up. `refuse`: the server says it is too late. */
async function signedIn(page: Page, refuse = false) {
  let done = false;
  await page.route('**/api/v1/auth/me', (route) =>
    route.fulfill({
      json: { id: 'u1', name: 'Ana Ruiz', email: 'ana@example.com', role: 'CUSTOMER', status: 'ACTIVE' },
    }),
  );
  await page.route(/\/api\/v1\/me\/booking-items/, (route) => {
    const past = new URL(route.request().url()).searchParams.get('scope') === 'PAST';
    const content = past === done ? [item(done ? cancelled : booking)] : [];
    return route.fulfill({
      json: { content, page: { number: 0, size: 20, totalElements: content.length, totalPages: content.length } },
    });
  });
  await page.route('**/api/v1/me/bookings/b1', (route) => route.fulfill({ json: done ? cancelled : booking }));
  await page.route('**/api/v1/me/bookings/b1/cancel', (route) => {
    if (refuse) {
      return route.fulfill({
        status: 422,
        contentType: 'application/problem+json',
        json: { type: 'x/too-late-to-cancel', title: 'x', status: 422, studioPhone: '(212) 555-0147' },
      });
    }
    done = true;
    return route.fulfill({ json: cancelled });
  });
}

const cancelButton = (page: Page) => page.getByRole('button', { name: /^Cancel booking: Wheel throwing basics/ });
const confirm = (page: Page) => page.getByRole('dialog').getByRole('button', { name: 'Cancel booking' });

test(
  'My bookings reads in order: the class, until when it can be cancelled, the button',
  { tag: '@US-20' },
  async ({ page, listening }) => {
    await signedIn(page);
    await listening.open('/my/bookings', 'My bookings');
    const said = await listening.readTo(/Cancel booking: Wheel throwing basics/);
    expect(said).toMatch(/Coming up/i);
    expect(said).toMatch(/12 Jan 2027/);
    expect(said).toMatch(/Mira Chen/);
    expect(said).toMatch(/Cancel online until/);
  },
);

test(
  'cancelling: the question, then that it is cancelled and a seat is free',
  { tag: '@AC-21.1' },
  async ({ page, listening }) => {
    await signedIn(page);
    await listening.open('/my/bookings', 'My bookings');
    const question = await listening.heard(() => cancelButton(page).click());
    expect(question).toMatch(/Cancel your booking for Wheel throwing basics on Tue/);
    expect(question).toMatch(/Keep my seat/);
    const said = await listening.heard(() => confirm(page).click());
    expect(said).toMatch(/Booking cancelled/);
    expect(said).toMatch(/to book again while seats are left/);
  },
);

test('a refused cancellation says why and what to do', { tag: '@AC-21.3' }, async ({ page, listening }) => {
  await signedIn(page, true);
  await listening.open('/my/bookings', 'My bookings');
  await listening.heard(() => cancelButton(page).click());
  const said = await listening.heard(() => confirm(page).click());
  expect(said).toMatch(/Too late to cancel online/);
  expect(said).toMatch(/555/);
});
