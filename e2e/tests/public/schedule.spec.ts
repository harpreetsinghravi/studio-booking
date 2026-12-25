import type { Locator, Page } from '@playwright/test';
import { expect, test } from '../../fixtures';
import { createClass, farDate, uniqueTitle } from '../../support/api';
import { calmDate, dayBefore, dayText, zoneOf } from '../../support/studio-time';

// US-09 and US-10. The time boundaries (AC-09.3, 09.4) and the class with 5 bookings (the "3 seats left" of AC-09.1)
// are backend tests: the server's clock and counters can't be set from a browser.

/** The class's row, asking for further pages until it is shown: other tests add classes all the time. */
async function scheduleRow(page: Page, title: string): Promise<Locator> {
  const row = page.getByRole('listitem').filter({ has: page.getByRole('link', { name: title, exact: true }) });
  const more = page.getByRole('button', { name: 'Show more classes' });
  const rows = page.locator('li.row');
  await expect(rows.first()).toBeVisible();
  while ((await row.count()) === 0) {
    await expect(more, `a further page of the schedule to search for "${title}"`).toBeVisible();
    const before = await rows.count();
    await more.click();
    await expect.poll(() => rows.count()).toBeGreaterThan(before);
  }
  return row;
}

/** Below 860px the header's links are behind "Menu". */
async function openSchedule(page: Page): Promise<void> {
  const menu = page.getByRole('button', { name: 'Menu' });
  if (await menu.isVisible()) await menu.click();
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Schedule' }).click();
  await expect(page.getByRole('heading', { level: 1, name: /^Clay classes in Brook\u00ad?lyn/ })).toBeFocused();
}

test.describe('US-09 the public schedule', () => {
  test(
    'lists upcoming classes in start order with time, length, teacher and seats',
    { tag: ['@US-09', '@AC-09.1', '@smoke', '@a11y'] },
    async ({ page, baseURL, expectAccessible }) => {
      const date = calmDate(farDate());
      const later = await createClass(baseURL!, { title: uniqueTitle('Pinch pots'), date, time: '18:30' });
      const sooner = await createClass(baseURL!, {
        title: uniqueTitle('Wheel throwing basics'),
        date,
        time: '10:00',
        capacity: 8,
      });
      const teacher = (await (await page.request.get(`/api/v1/classes/${sooner.id}`)).json()).teacherName as string;

      await page.goto('/');
      await expect(page).toHaveTitle('Class schedule | Fig Street Pottery');
      const first = await scheduleRow(page, sooner.title);
      const second = await scheduleRow(page, later.title);
      await expect(first).toContainText(dayText(date));
      await expect(first).toContainText(`10:00 AM – 12:00 PM ${zoneOf(date)} · 2 h · with ${teacher}`);
      await expect(first).toContainText('8 seats left');
      await expect(second).toContainText('6 seats left');
      const titles = await page.getByRole('heading', { level: 3 }).allInnerTexts();
      expect(titles.indexOf(sooner.title)).toBeLessThan(titles.indexOf(later.title));
      await expectAccessible();

      await first.getByRole('link', { name: /^Book a seat ?: / }).click();
      await expect(page.getByRole('heading', { level: 1, name: sooner.title })).toBeFocused();
      await openSchedule(page);
    },
  );

  test(
    'shows the price on a class’s row, and none for a class without one',
    { tag: ['@US-09', '@a11y'] },
    async ({ page, baseURL, expectAccessible }) => {
      const date = calmDate(farDate());
      const priced = await createClass(baseURL!, { title: uniqueTitle('Coil vessels'), date, priceUsd: '45.50' });
      const free = await createClass(baseURL!, { title: uniqueTitle('Open studio'), date, priceUsd: null });

      await page.goto('/');
      // SR-01: what a screen reader gets has the seats and the price as two pieces, not one run of words.
      await expect(await scheduleRow(page, priced.title)).toMatchAriaSnapshot(`
        - listitem:
          - text: 6 seats left
          - paragraph: $45.50, paid at the studio
      `);
      const without = await scheduleRow(page, free.title);
      await expect(without).toContainText('seats left');
      await expect(without).not.toContainText('$');
      await expect(without).not.toContainText('paid at the studio');
      await expectAccessible();
    },
  );

  // Stubbed, and held until the page is measured: nothing that was on screen may move when the answer comes, and the
  // time-zone note arrives right under the message, not after the height kept for the rows (OI-E3).
  test('an empty schedule takes the loading rows’ place without a layout shift', async ({ page, browserName }) => {
    const height = 844;
    await page.setViewportSize({ width: 390, height });
    let answer = (): void => undefined;
    const held = new Promise<void>((resolve) => (answer = resolve));
    await page.route(/\/api\/v1\/classes(\?|$)/, async (route) => {
      await held;
      await route.fulfill({ json: { content: [], page: { number: 0, size: 20, totalElements: 0, totalPages: 0 } } });
    });
    await page.goto('/');
    const heading = page.getByRole('heading', { level: 1 });
    const footer = page.getByRole('contentinfo');
    const note = page.getByText('Times are New York time.');
    const top = async (locator: typeof footer) => (await locator.boundingBox())!.y;
    await expect(footer).toContainText('Fig Street Pottery');
    await page.evaluate(() => document.fonts.ready);
    await expect(note).toHaveCount(0);
    const before = await top(heading);
    expect(await top(footer)).toBeGreaterThanOrEqual(height);
    // Only Chromium measures layout shifts; the other engines are held to the positions.
    if (browserName === 'chromium') {
      await page.evaluate(() => {
        const moved = window as unknown as { shifted: number };
        moved.shifted = 0;
        new PerformanceObserver((list) => {
          for (const entry of list.getEntries()) moved.shifted += (entry as unknown as { value: number }).value;
        }).observe({ type: 'layout-shift' });
      });
    }

    answer();
    const empty = page.getByRole('heading', { name: 'No classes scheduled yet. Check back soon.' });
    await expect(empty).toBeVisible();
    await expect(note).toBeVisible();
    const message = (await page.getByRole('status').filter({ has: empty }).boundingBox())!;
    expect((await top(note)) - (message.y + message.height)).toBeLessThan(48);
    expect(await top(heading)).toBe(before);
    expect(await top(footer)).toBeGreaterThanOrEqual(height);
    if (browserName === 'chromium') {
      await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      expect(await page.evaluate(() => (window as unknown as { shifted: number }).shifted)).toBeLessThan(0.01);
    }
  });

  test(
    'with nothing scheduled, says so and gives the studio’s contacts',
    { tag: ['@US-09', '@AC-09.5', '@a11y'] },
    async ({ page, expectAccessible }) => {
      // The shared stack always has classes: the empty answer is stubbed.
      await page.route(/\/api\/v1\/classes(\?|$)/, (route) =>
        route.fulfill({ json: { content: [], page: { number: 0, size: 20, totalElements: 0, totalPages: 0 } } }),
      );
      await page.goto('/');
      const main = page.getByRole('main');
      await expect(main.getByRole('heading', { name: 'No classes scheduled yet. Check back soon.' })).toBeVisible();
      await expect(main.getByRole('link', { name: '(212) 555-0147' }).first()).toBeVisible();
      await expect(main.getByRole('link', { name: 'hello@example.com' })).toBeVisible();
      await expectAccessible();
    },
  );

  test(
    'every public page says the studio, classes and people are sample data',
    { tag: ['@US-09', '@AC-09.6'] },
    async ({ page, baseURL }) => {
      const item = await createClass(baseURL!, { title: uniqueTitle('Glazing workshop'), date: farDate() });
      for (const path of ['/', `/classes/${item.id}`, '/sign-in', '/forgot-password', '/nowhere-at-all']) {
        await page.goto(path);
        await expect(page.getByText('Classes, teachers and people are sample data.'), path).toBeVisible();
      }
    },
  );

  test(
    'no response invites a search engine before go-live',
    { tag: ['@US-09', '@AC-09.7'] },
    async ({ baseURL, request }) => {
      const item = await createClass(baseURL!, { title: uniqueTitle('Coil vessels'), date: farDate() });
      for (const path of ['/', `/classes/${item.id}`, '/privacy', '/api/v1/classes', '/favicon.ico', '/no-such-page']) {
        const response = await request.get(path);
        expect(response.headers()['x-robots-tag'], path).toContain('noindex');
      }
      const robots = await request.get('/robots.txt');
      expect(await robots.text()).not.toMatch(/^Disallow:\s*\S/m);
    },
  );
});

test.describe('US-10 class details', () => {
  test(
    'shows the class with its time range, teacher, seats, price and cancel-by time',
    { tag: ['@US-10', '@AC-10.1', '@smoke', '@a11y'] },
    async ({ page, baseURL, expectAccessible }) => {
      const date = calmDate(farDate());
      const item = await createClass(baseURL!, {
        title: uniqueTitle('Wheel throwing basics'),
        date,
        time: '18:30',
        capacity: 8,
        priceUsd: '45.00',
        description: 'Centre a ball of clay, open it, pull up the walls.',
      });
      await page.goto(`/classes/${item.id}`);

      await expect(page.getByRole('heading', { level: 1, name: item.title })).toBeVisible();
      await expect(page).toHaveTitle(new RegExp(`^${item.title}, .+ \\| Fig Street Pottery$`));
      await expect(page.getByRole('main')).toContainText('Centre a ball of clay, open it, pull up the walls.');
      const card = page.getByRole('complementary');
      await expect(card).toContainText(dayText(date));
      await expect(card).toContainText(`6:30 PM – 8:30 PM ${zoneOf(date)}`);
      await expect(card).toContainText('8 seats left of 8');
      await expect(card).toContainText('$45, paid at the studio');
      await expect(card).toContainText(
        // AC-10.1 says "cancel online until": not said until online cancelling exists (2c).
        `If you book now, you can cancel until ${dayText(dayBefore(date))}, 6:30 PM ${zoneOf(date)}.`,
      );
      const teacher = (await (await page.request.get(`/api/v1/classes/${item.id}`)).json()).teacherName as string;
      await expect(page.getByRole('article')).toContainText(teacher);
      // A visitor books after signing in: that is a link, and nothing on the page is a button.
      await expect(card.getByRole('link', { name: 'Sign in to book' })).toBeVisible();
      await expect(page.getByRole('main').getByRole('button')).toHaveCount(0);
      await expectAccessible();
    },
  );

  test('shows no price when the class has none', { tag: ['@US-10', '@AC-10.2'] }, async ({ page, baseURL }) => {
    const item = await createClass(baseURL!, { title: uniqueTitle('Pinch pots'), date: farDate(), priceUsd: null });
    await page.goto(`/classes/${item.id}`);
    await expect(page.getByRole('complementary')).toContainText('seats left');
    await expect(page.getByRole('main')).not.toContainText('$');
    await expect(page.getByRole('main')).not.toContainText('Price');
  });

  test.describe('an address that does not exist', () => {
    test.use({ expectedHttpErrors: [404] });

    for (const [what, id] of [
      ['an unknown class', '00000000-0000-4000-8000-000000000000'],
      ['a damaged address', 'not-a-class'],
    ]) {
      test(
        `${what} shows "Class not found" with a link to the schedule`,
        { tag: ['@US-10', '@AC-10.3', '@a11y'] },
        async ({ page, expectAccessible }) => {
          await page.goto(`/classes/${id}`);
          await expect(page.getByRole('heading', { level: 1, name: 'Class not found' })).toBeVisible();
          await expect(page).toHaveTitle('Class not found | Fig Street Pottery');
          await expectAccessible();
          await page.getByRole('link', { name: 'See the schedule' }).click();
          await expect(page.getByRole('heading', { level: 1, name: /^Clay classes/ })).toBeFocused();
        },
      );
    }
  });
});
