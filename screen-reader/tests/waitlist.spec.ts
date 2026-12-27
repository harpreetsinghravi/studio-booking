import type { Page } from '@playwright/test';
import { expect, test } from '../fixtures';

// US-26 to US-28: what is said when joining, waiting, leaving and holding a seat from the waitlist.

test.beforeEach(({ page }) => page.clock.setFixedTime(new Date('2027-01-04T15:00:00Z')));

const classInfo = {
  id: 'c1',
  title: 'Wheel throwing basics',
  startAt: '2027-01-12T23:30:00Z',
  endAt: '2027-01-13T01:30:00Z',
  teacherName: 'Mira Chen',
  promotionCutoff: '2027-01-12T21:30:00Z',
  status: 'SCHEDULED',
};
const place = (position: number | null, status = 'WAITING') => ({
  id: 'e1',
  classInfo,
  status,
  position,
  waitlistOpen: true,
  joinedAt: '2027-01-04T15:00:00Z',
});
const promoted = {
  id: 'b1',
  classInfo,
  status: 'CONFIRMED',
  source: 'PROMOTION',
  bookedAt: '2027-01-04T15:00:00Z',
  cancelBy: '2027-01-11T23:30:00Z',
  cancellableOnline: true,
};

/** A signed-in customer on the full class of the stubs, with this place or seat. */
async function signedIn(page: Page, mine: { waitlistEntry?: object | null; booking?: object | null } = {}) {
  await page.route('**/api/v1/auth/me', (route) =>
    route.fulfill({
      json: { id: 'u1', name: 'Ana Ruiz', email: 'ana@example.com', role: 'CUSTOMER', status: 'ACTIVE' },
    }),
  );
  await page.route('**/api/v1/classes/c1', async (route) => {
    const response = await route.fetch();
    await route.fulfill({
      response,
      json: { ...(await response.json()), seatsLeft: 0, availability: 'FULL', waitlistOpen: true },
    });
  });
  await page.route('**/api/v1/me/class-states/c1', (route) =>
    route.fulfill({ json: { classId: 'c1', booking: null, waitlistEntry: null, ...mine } }),
  );
}

test('joining the waitlist: when it closes, the button, and the number in line', async ({ page, listening }) => {
  await signedIn(page);
  await page.route('**/api/v1/me/waitlist-entries', (route) => route.fulfill({ status: 201, json: place(2) }));
  await listening.open('/classes/c1', 'Wheel throwing basics');
  const before = await listening.readTo(/Join the waitlist, button|button, Join the waitlist/);
  // What happens with a free seat is read before the button (D1).
  expect(before).toMatch(/If a seat comes free, we book it for you/);
  expect(before).toMatch(/waitlist closes/i);
  const said = await listening.heard(() => page.getByRole('button', { name: 'Join the waitlist' }).click());
  expect(said).toMatch(/number 2 on the waitlist/i);
});

test('waiting: the place in line and what happens with a free seat are read before the way out', async ({
  page,
  listening,
}) => {
  await signedIn(page, { waitlistEntry: place(2) });
  await listening.open('/classes/c1', 'Wheel throwing basics');
  const said = await listening.readTo(/Leave the waitlist, button|button, Leave the waitlist/);
  expect(said.match(/number 2 on the waitlist/gi)).toHaveLength(1);
  expect(said).toMatch(/If a seat comes free, we book it for you and email you/);
});

test('leaving: the question names the class, and that it was left is said', async ({ page, listening }) => {
  await signedIn(page, { waitlistEntry: place(2) });
  await page.route('**/api/v1/me/waitlist-entries/e1', (route) => route.fulfill({ json: place(2) }));
  await page.route('**/api/v1/me/waitlist-entries/e1/leave', (route) => route.fulfill({ json: place(null, 'LEFT') }));
  await listening.open('/classes/c1', 'Wheel throwing basics');
  const question = await listening.heard(() => page.getByRole('button', { name: 'Leave the waitlist' }).click());
  expect(question).toMatch(/Leave the waitlist for Wheel throwing basics/);
  expect(question).toMatch(/Keep my place/);
  expect(question).toMatch(/number 2/);
  const said = await listening.heard(() =>
    page.getByRole('dialog').getByRole('button', { name: 'Leave waitlist' }).click(),
  );
  expect(said).toMatch(/You left the waitlist for Wheel throwing basics/);
});

test('a seat from the waitlist: said in My bookings with its last moment to cancel', async ({ page, listening }) => {
  await signedIn(page);
  await page.route('**/api/v1/me/booking-items*', (route) => {
    const past = new URL(route.request().url()).searchParams.get('scope') === 'PAST';
    const content = past
      ? []
      : [{ kind: 'BOOKING', id: 'b1', classInfo, sortAt: classInfo.startAt, booking: promoted }];
    return route.fulfill({
      json: { content, page: { number: 0, size: 20, totalElements: content.length, totalPages: content.length } },
    });
  });
  await listening.open('/my/bookings', 'My bookings');
  const said = await listening.readTo(/Cancel booking/);
  expect(said).toMatch(/You have a seat from the waitlist/);
  expect(said).toMatch(/Cancel online until/);
});
