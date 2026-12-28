import type { Page } from '@playwright/test';
import { expect, test } from '../fixtures';

// US-32, US-33, US-24: the waitlist and attendance on a class's list, and the dialog to book for a customer.

const teacher = { id: 's1', name: 'Mira Chen', email: 'mira@example.com', role: 'TEACHER', status: 'ACTIVE' };
const person = (id: string, name: string) => ({
  id,
  name,
  email: `${name.split(' ')[0].toLowerCase()}@example.com`,
  phone: null,
});

/** Signed in as a teacher, on a class with one booking and one waiting; marking and booking work. */
async function office(page: Page, started: boolean) {
  await page.clock.setFixedTime(new Date('2027-01-16T15:30:00Z'));
  await page.route('**/api/v1/auth/me', (route) => route.fulfill({ json: teacher }));
  const classInfo = {
    id: 'c2',
    title: 'Pinch pots',
    startAt: '2027-01-16T15:00:00Z',
    startLocal: '2027-01-16T10:00',
    durationMinutes: 120,
    teacherName: 'Mira Chen',
    promotionCutoff: '2027-01-16T13:00:00Z',
    capacity: 6,
    confirmedCount: 1,
    waitingCount: 1,
    status: 'SCHEDULED',
    started,
    priceUsd: '35.00',
  };
  await page.route('**/api/v1/staff/classes/c2/roster', (route) =>
    route.fulfill({
      json: {
        classInfo,
        bookings: [
          {
            bookingId: 'b1',
            customer: person('u1', 'Ana Ruiz'),
            bookedAt: '2027-01-04T15:00:00Z',
            source: 'SELF',
            attendance: null,
          },
        ],
        attendanceWindow: { opensAt: '2027-01-16T15:00:00Z', closesAt: '2027-01-23T15:00:00Z', open: started },
      },
    }),
  );
  await page.route('**/api/v1/staff/classes/c2/waitlist*', (route) =>
    route.fulfill({
      json: {
        content: [
          {
            entryId: 'w1',
            position: 1,
            customer: person('u2', 'Ben Okafor'),
            joinedAt: '2027-01-05T15:00:00Z',
            source: 'SELF',
          },
        ],
        page: { number: 0, size: 100, totalElements: 1, totalPages: 1 },
      },
    }),
  );
  await page.route('**/api/v1/staff/bookings/b1/attendance', (route) =>
    route.fulfill({ json: { bookingId: 'b1', value: 'ATTENDED' } }),
  );
  await page.route('**/api/v1/staff/customers*', (route) =>
    route.fulfill({ json: { content: [{ id: 'u9', name: 'Cara Diaz', email: 'cara@example.com' }] } }),
  );
  await page.route('**/api/v1/staff/classes/c2/bookings', (route) =>
    route.fulfill({ status: 201, json: { id: 'b9' } }),
  );
}

test(
  'the waitlist is read in order, with how to reach each person',
  { tag: '@AC-32.1' },
  async ({ page, listening }) => {
    await office(page, false);
    await listening.open('/office/classes/c2', 'Pinch pots');
    const said = await listening.readTo(/ben at example/i);
    expect(said).toMatch(/Waitlist/);
    expect(said).toMatch(/Ben Okafor/);
  },
);

test('a mark says whose it is, and that it is saved', { tag: '@AC-33.1' }, async ({ page, listening }) => {
  await office(page, true);
  await listening.open('/office/classes/c2', 'Pinch pots');
  const read = await listening.readTo(/No-show/);
  expect(read).toMatch(/Attendance for Ana Ruiz/);
  const said = await listening.heard(() => page.getByText('Attended', { exact: true }).click());
  expect(said).toMatch(/Ana Ruiz marked Attended/);
});

test(
  'booking for a customer: the dialog, the number found, and the result',
  { tag: '@AC-24.1' },
  async ({ page, listening }) => {
    await office(page, false);
    await listening.open('/office/classes/c2', 'Pinch pots');
    const opened = await listening.heard(() => page.getByRole('button', { name: 'Book for a customer' }).click());
    expect(opened).toMatch(/Book for a customer/);
    expect(opened).toMatch(/Find a customer/);
    const found = await listening.heard(() => page.getByLabel('Find a customer').fill('car'));
    expect(found).toMatch(/1 customer found/);
    await page.getByRole('radio', { name: /Cara Diaz/ }).check();
    const said = await listening.heard(() => page.getByRole('button', { name: 'Book Cara Diaz' }).click());
    expect(said).toMatch(/Cara Diaz is booked/);
  },
);
