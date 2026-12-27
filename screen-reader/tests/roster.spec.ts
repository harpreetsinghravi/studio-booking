import type { Page } from '@playwright/test';
import { expect, test } from '../fixtures';

const teacher = { id: 's1', name: 'Mira Chen', email: 'mira@example.com', role: 'TEACHER', status: 'ACTIVE' };
const ana = {
  bookingId: 'b1',
  customer: { id: 'u1', name: 'Ana Ruiz', email: 'ana@example.com', phone: '555-0142' },
  bookedAt: '2027-01-04T15:00:00Z',
  source: 'SELF',
  attendance: null,
};

/** Signed in as a teacher, on a class with one booking; cancelling it works. */
async function office(page: Page) {
  let bookings = [ana];
  await page.clock.setFixedTime(new Date('2027-01-04T15:00:00Z'));
  await page.route('**/api/v1/auth/me', (route) => route.fulfill({ json: teacher }));
  await page.route('**/api/v1/staff/classes/c2/roster', (route) =>
    route.fulfill({
      json: {
        classInfo: {
          id: 'c2',
          title: 'Pinch pots',
          startAt: '2027-01-16T15:00:00Z',
          startLocal: '2027-01-16T10:00',
          durationMinutes: 120,
          teacherName: 'Mira Chen',
          promotionCutoff: '2027-01-16T13:00:00Z',
          capacity: 6,
          confirmedCount: bookings.length,
          waitingCount: 0,
          status: 'SCHEDULED',
          started: false,
          priceUsd: '35.00',
        },
        bookings,
        attendanceWindow: { opensAt: '2027-01-16T15:00:00Z', closesAt: '2027-01-23T15:00:00Z', open: false },
      },
    }),
  );
  await page.route('**/api/v1/staff/classes/c2/waitlist*', (route) =>
    route.fulfill({ json: { content: [], page: { number: 0, size: 100, totalElements: 0, totalPages: 0 } } }),
  );
  await page.route('**/api/v1/staff/bookings/b1/cancel', (route) => {
    bookings = [];
    return route.fulfill({ json: { id: 'b1' } });
  });
}

test(
  'the roster: the class, the count and each customer with how to reach them',
  { tag: '@AC-22.1' },
  async ({ page, listening }) => {
    await office(page);
    await listening.open('/office/classes/c2', 'Pinch pots');
    const said = await listening.readTo(/Cancel booking: Ana Ruiz/);
    expect(said).toMatch(/1 of 6 booked/);
    expect(said).toMatch(/ana at example/i);
    expect(said).toMatch(/555/);
  },
);

test(
  'cancelling for a customer: the question by name, then the result',
  { tag: '@AC-23.1' },
  async ({ page, listening }) => {
    await office(page);
    await listening.open('/office/classes/c2', 'Pinch pots');
    const question = await listening.heard(() =>
      page.getByRole('button', { name: 'Cancel booking: Ana Ruiz' }).click(),
    );
    expect(question).toMatch(/Cancel Ana Ruiz.s booking for Pinch pots/);
    const said = await listening.heard(() =>
      page.getByRole('dialog').getByRole('button', { name: 'Cancel booking' }).click(),
    );
    expect(said).toMatch(/Ana Ruiz.s booking was cancelled/);
  },
);

// US-31. The page's own stubs answer the roster; the class is read and cancelled here.
test(
  'cancelling a class: the question says who is emailed, then the result',
  { tag: '@AC-31.1' },
  async ({ page, listening }) => {
    await office(page);
    await page.route('**/api/v1/staff/classes/c2', (route) =>
      route.fulfill({
        json: {
          id: 'c2',
          title: 'Pinch pots',
          startAt: '2027-01-16T15:00:00Z',
          confirmedCount: 1,
          waitingCount: 0,
          status: 'SCHEDULED',
          started: false,
        },
      }),
    );
    await page.route('**/api/v1/staff/classes/c2/cancel', (route) =>
      route.fulfill({
        json: { classId: 'c2', status: 'CANCELLED', cancelledBookings: 1, cancelledWaitlistEntries: 0 },
      }),
    );
    await listening.open('/office/classes/c2', 'Pinch pots');
    const question = await listening.heard(() => page.getByRole('button', { name: 'Cancel class' }).click());
    expect(question).toMatch(/Cancel Pinch pots/);
    expect(question).toMatch(/1 booked person will be emailed/);
    const said = await listening.heard(() =>
      page.getByRole('dialog').getByRole('button', { name: 'Cancel class' }).click(),
    );
    expect(said).toMatch(/1 person was emailed/);
  },
);
