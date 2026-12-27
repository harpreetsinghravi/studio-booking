import { expect, test } from '../../fixtures';

// Layout that only a real browser can answer for. The answers are stubbed, so no data is needed.
const item = {
  id: 'c1',
  title: 'W'.repeat(80),
  startAt: '2030-01-15T23:30:00Z',
  startLocal: '2030-01-15T18:30',
  endAt: '2030-01-16T01:30:00Z',
  durationMinutes: 120,
  teacherName: 'M'.repeat(100),
  capacity: 8,
  seatsLeft: 3,
  status: 'SCHEDULED',
  availability: 'AVAILABLE',
  waitlistOpen: false,
};
const details = {
  ...item,
  description: 'A small bowl from a ball of clay.',
  priceUsd: '45.00',
  started: false,
  promotionCutoff: '2030-01-15T21:30:00Z',
  cancelByIfBookedNow: '2030-01-14T23:30:00Z',
  cancellableOnlineIfBookedNow: true,
};

/** Pixels the page can be scrolled sideways. */
const sideways = () => document.documentElement.scrollWidth - document.documentElement.clientWidth;

test.describe('layout', () => {
  test.beforeEach(async ({ page }) => {
    await page.route(/\/api\/v1\/classes(\?|$)/, (route) =>
      route.fulfill({ json: { content: [item], page: { number: 0, size: 20, totalElements: 1, totalPages: 1 } } }),
    );
    await page.route('**/api/v1/classes/c1', (route) => route.fulfill({ json: details }));
  });

  test('the handset menu opens below the header row: "Menu" stays where it was', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/');
    const menu = page.getByRole('button', { name: 'Menu' });
    const mark = page.getByRole('banner').getByRole('link', { name: 'Fig Street Pottery' });
    // The strip above the header is a pixel taller for some 20 ms, while its fonts arrive one after another.
    await expect(menu).toBeVisible();
    await page.evaluate(() => document.fonts.ready.then(() => undefined));
    const closed = (await menu.boundingBox())!;
    await menu.click();
    const links = page.getByRole('navigation', { name: 'Main' });
    await expect(links).toBeVisible();
    expect(await menu.boundingBox()).toEqual(closed);

    const markBox = (await mark.boundingBox())!;
    expect(Math.abs(markBox.y + markBox.height / 2 - (closed.y + closed.height / 2))).toBeLessThan(2);
    expect((await links.boundingBox())!.y).toBeGreaterThanOrEqual(closed.y + closed.height);

    await menu.click();
    await expect(links).toBeHidden();
  });

  test(
    'a title and a name without spaces never widen a narrow page',
    { tag: ['@US-09', '@US-10'] },
    async ({ page }) => {
      await page.setViewportSize({ width: 320, height: 740 });
      for (const path of ['/', '/classes/c1']) {
        await page.goto(path);
        await expect(page.getByRole('main')).toContainText(item.teacherName);
        expect(await page.evaluate(sideways), path).toBe(0);
      }
    },
  );
});
