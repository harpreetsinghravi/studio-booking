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
        priceUsd: null,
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
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(scrolled - 50);
});
