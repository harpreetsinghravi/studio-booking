import type { Page } from '@playwright/test';
import { expect, test } from '../../fixtures';

// Back from a class. The schedule is stubbed: two pages of classes, one a day.
const item = (day: number) => ({
  id: `c${day}`,
  title: `Class ${day}`,
  startAt: new Date(Date.UTC(2030, 0, day, 23, 30)).toISOString(),
  startLocal: '2030-01-15T18:30',
  endAt: new Date(Date.UTC(2030, 0, day + 1, 1, 30)).toISOString(),
  durationMinutes: 120,
  teacherName: 'Mira Chen',
  capacity: 8,
  seatsLeft: 3,
  status: 'SCHEDULED',
  availability: 'AVAILABLE',
  waitlistOpen: false,
  priceUsd: '45.00',
  promotionCutoff: new Date(Date.UTC(2030, 0, day, 21, 30)).toISOString(),
});

test('Back from a class returns to the same rows and place', { tag: ['@US-09'] }, async ({ page }) => {
  await page.route(/\/api\/v1\/classes(\?|$)/, (route) => {
    const number = Number(new URL(route.request().url()).searchParams.get('page'));
    const content = Array.from({ length: number === 0 ? 20 : 10 }, (_, i) => item(number * 20 + i + 1));
    return route.fulfill({ json: { content, page: { number, size: 20, totalElements: 30, totalPages: 2 } } });
  });
  await page.route('**/api/v1/classes/c28', (route) =>
    route.fulfill({
      json: {
        ...item(28),
        description: 'A small bowl from a ball of clay.',
        priceUsd: '45.00',
        started: false,
        promotionCutoff: item(28).startAt,
        cancelByIfBookedNow: item(27).startAt,
        cancellableOnlineIfBookedNow: true,
      },
    }),
  );
  await page.goto('/');
  await page.getByRole('button', { name: 'Show more classes' }).click();
  const link = page.getByRole('link', { name: 'Class 28', exact: true });
  await link.scrollIntoViewIfNeeded();
  const scrolled = await page.evaluate(() => window.scrollY);
  await link.click();
  await expect(page.getByRole('heading', { level: 1, name: 'Class 28' })).toBeFocused();

  await page.goBack();
  await expect(page.locator('li.row')).toHaveCount(30);
  await expect(link).toBeFocused();
  await expect(link).toBeInViewport();
  await expect(page.locator('li.row').filter({ has: link })).toContainText('$45, paid at the studio');
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(scrolled - 50);
});

// What has changed by the time of the way back (N-1). The server's list is mutable, and its answers can be held.
async function stubSchedule(page: Page) {
  const server = {
    classes: Array.from({ length: 50 }, (_, i) => item(i + 1)),
    fails: false,
    gate: Promise.resolve(),
    held: (page: number) => page >= 0,
  };
  await page.route(/\/api\/v1\/classes(\?|$)/, async (route) => {
    const number = Number(new URL(route.request().url()).searchParams.get('page'));
    if (server.held(number)) await server.gate;
    if (server.fails) return route.fulfill({ status: 503, contentType: 'application/problem+json', body: '{}' });
    return route.fulfill({
      json: {
        content: server.classes.slice(number * 20, number * 20 + 20),
        page: {
          number,
          size: 20,
          totalElements: server.classes.length,
          totalPages: Math.ceil(server.classes.length / 20),
        },
      },
    });
  });
  await page.route(/\/api\/v1\/classes\/c\d+$/, (route) => {
    const day = Number(route.request().url().split('/c').pop());
    return route.fulfill({
      json: {
        ...item(day),
        description: 'A small bowl from a ball of clay.',
        priceUsd: null,
        started: false,
        promotionCutoff: item(day).startAt,
        cancelByIfBookedNow: item(day).startAt,
        cancellableOnlineIfBookedNow: true,
      },
    });
  });
  const hold = (held = server.held) => {
    server.held = held;
    let release = () => {};
    server.gate = new Promise<void>((resolve) => (release = resolve));
    return () => release();
  };
  return { server, hold };
}

/** Loads 40 classes, opens one and answers its link and how far down the window it was. */
async function openFromSecondPage(page: Page, name: string) {
  await page.clock.setFixedTime(new Date('2029-12-20T12:00:00Z'));
  await page.goto('/');
  await page.getByRole('button', { name: 'Show more classes' }).click();
  await expect(page.locator('li.row')).toHaveCount(40);
  const link = page.getByRole('link', { name, exact: true });
  await link.evaluate((element) => element.scrollIntoView({ block: 'center' }));
  const top = () => link.evaluate((element) => Math.round(element.getBoundingClientRect().top));
  const before = await top();
  await link.click();
  await expect(page.getByRole('heading', { level: 1, name })).toBeFocused();
  return { link, top, before };
}

const row = (page: Page, day: number) => page.locator(`li.row[data-id="c${day}"]`);

test(
  'after Back the kept rows show at once, then become what the schedule says now',
  { tag: ['@US-09'] },
  async ({ page }) => {
    const { server, hold } = await stubSchedule(page);
    const { link, top, before } = await openFromSecondPage(page, 'Class 28');

    // Meanwhile two classes start, one fills and one is added among the later rows.
    await page.clock.setFixedTime(new Date('2030-01-03T12:00:00Z'));
    const added = { ...item(30), id: 'c99', title: 'Added since', startAt: '2030-01-30T23:45:00.000Z' };
    server.classes = [...server.classes.slice(2, 30), added, ...server.classes.slice(30)];
    server.classes = server.classes.map((c) => (c.id === 'c31' ? { ...c, seatsLeft: 0, availability: 'FULL' } : c));
    const release = hold();
    await page.goBack();

    // Before any answer: what was kept, less the classes that have started.
    await expect(page.locator('li.row')).toHaveCount(38);
    await expect(row(page, 1)).toHaveCount(0);
    await expect(row(page, 31)).toContainText('3 seats left');
    await expect(link).toBeFocused();
    await expect.poll(async () => Math.abs((await top()) - before)).toBeLessThanOrEqual(2);

    release();
    await expect(row(page, 31)).toContainText('Full');
    await expect(page.getByRole('link', { name: 'Added since', exact: true })).toBeAttached();
    await expect(page.locator('li.row')).toHaveCount(40); // the two pages, as the server has them now
    await expect(row(page, 1)).toHaveCount(0);
    await expect(link).toBeFocused();
    await expect.poll(async () => Math.abs((await top()) - before)).toBeLessThanOrEqual(2);
  },
);

test('the way back to a class is used once', { tag: ['@US-09'] }, async ({ page }) => {
  await stubSchedule(page);
  const { link } = await openFromSecondPage(page, 'Class 28');
  await page.goBack();
  await expect(link).toBeFocused();

  await page.evaluate(() => window.scrollTo(0, 0));
  await page.getByRole('banner').getByRole('link', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Sign in' })).toBeVisible();
  await page.goBack();

  await expect(page.locator('li.row')).toHaveCount(40);
  // Long enough for a late jump: the router's scroll and the page's own come after the rows.
  await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 300)));
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
  await expect(link).not.toBeFocused();
});

test('“Show more” pressed during the re-read waits for it', { tag: ['@US-09'] }, async ({ page }) => {
  const { hold } = await stubSchedule(page);
  await openFromSecondPage(page, 'Class 28');
  // Page 0 is slow; whatever else is asked for would be answered first.
  const release = hold((number) => number === 0);
  await page.goBack();
  await page.getByRole('button', { name: 'Show more classes' }).click();
  await expect(page.getByRole('button', { name: 'Loading…' })).toBeVisible();
  release();
  await expect(page.locator('li.row')).toHaveCount(50);
  await expect(page.getByRole('link', { name: 'Class 41', exact: true })).toBeFocused();
});

test.describe('when the schedule cannot be read again', () => {
  test.use({ expectedHttpErrors: [503] });

  test('it says the list may be out of date', { tag: ['@US-09', '@a11y'] }, async ({ page, expectAccessible }) => {
    const { server } = await stubSchedule(page);
    const { link, top, before } = await openFromSecondPage(page, 'Class 28');
    server.fails = true;
    await page.goBack();
    const notice = page.locator('.outdated');
    await expect(notice).toContainText('We couldn’t check for changes, so this list may be out of date.');
    await expect(page.locator('li.row')).toHaveCount(40);
    await expect(link).toBeFocused();
    await expect.poll(async () => Math.abs((await top()) - before)).toBeLessThanOrEqual(2);
    await expectAccessible();

    server.fails = false;
    await notice.getByRole('button', { name: 'Try again' }).click();
    await expect(notice).toHaveCount(0);
    await expect(page.locator('li.row')).toHaveCount(40);
  });
});
