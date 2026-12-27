import type { Page } from '@playwright/test';
import { expect, test } from '../fixtures';

const admin = { id: 'u1', name: 'Olu Adeyemi', email: 'olu@example.com', role: 'ADMIN', status: 'ACTIVE' };
const row = (id: string, title: string, startAt: string, startLocal: string, confirmedCount: number, waiting = 0) => ({
  id,
  title,
  startAt,
  startLocal,
  durationMinutes: 120,
  teacherName: 'Mira Chen',
  promotionCutoff: new Date(Date.parse(startAt) - 7_200_000).toISOString(),
  capacity: 8,
  confirmedCount,
  waitingCount: waiting,
  status: 'SCHEDULED',
  started: false,
});
const pinch = row('c2', 'Pinch pots', '2027-01-16T15:00:00Z', '2027-01-16T10:00', 0);
const classes = [row('c1', 'Wheel throwing basics', '2027-01-12T23:30:00Z', '2027-01-12T18:30', 8, 2), pinch];

/** Signed in as an admin, with two upcoming classes; deleting the second one works. */
async function office(page: Page) {
  let content = classes;
  await page.clock.setFixedTime(new Date('2027-01-04T15:00:00Z'));
  await page.route('**/api/v1/auth/me', (route) => route.fulfill({ json: admin }));
  await page.route(/\/api\/v1\/staff\/classes(\?|$)/, (route) =>
    route.fulfill({
      json: { content, page: { number: 0, size: 20, totalElements: content.length, totalPages: 1 } },
    }),
  );
  await page.route('**/api/v1/staff/classes/c2', (route) => {
    if (route.request().method() === 'DELETE') {
      content = classes.slice(0, 1);
      return route.fulfill({ status: 204 });
    }
    return route.fulfill({
      headers: { etag: '"1"' },
      json: {
        ...pinch,
        description: 'Make two small pots by hand.',
        teacherId: 'u2',
        priceUsd: '35.00',
        hasHistory: false,
        version: 1,
      },
    });
  });
}

test(
  'the class list: each class with its start, teacher, bookings and status',
  { tag: '@AC-11.1' },
  async ({ page, listening }) => {
    await office(page);
    await listening.open('/office/classes', 'Classes');
    const said = await listening.readTo(/Actions for Pinch pots/);
    expect(said).toMatch(/Wheel throwing basics/);
    expect(said).toMatch(/8 of 8 booked/);
    expect(said).not.toMatch(/8 (\/|slash) 8/);
    expect(said).toMatch(/2 waiting/);
    expect(said).toMatch(/Mira Chen/);
  },
);

test(
  'deleting a class: the question, the consequence and the result are said',
  { tag: '@AC-14.1' },
  async ({ page, listening }) => {
    await office(page);
    await listening.open('/office/classes', 'Classes');
    await page.getByRole('button', { name: 'Actions for Pinch pots' }).click();
    const question = await listening.heard(() => page.getByRole('menuitem', { name: 'Delete' }).click());
    expect(question).toMatch(/Delete Pinch pots/);
    const result = await listening.heard(() =>
      page
        .getByRole('dialog')
        .getByRole('button', { name: /^Delete/ })
        .click(),
    );
    // SR-04: the result comes before anything of the list is read.
    expect(result).toMatch(/Pinch pots deleted/);
    const list = result.search(/Wheel throwing basics|column 1/);
    if (list >= 0) expect(result.indexOf('Pinch pots deleted')).toBeLessThan(list);
  },
);

test('the privacy notice reads in order, with its table', async ({ listening }) => {
  await listening.open('/privacy', 'Privacy notice');
  const said = await listening.readTo(/Print this page/);
  expect(said).toMatch(/draft awaiting legal review/);
  expect(said).toMatch(/Staff accounts/);
});
