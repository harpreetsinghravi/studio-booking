import { expect, tabKey, test } from '../../fixtures';

// Back-office behaviour that only a real browser can answer for. Every answer is stubbed, so no data is needed.
const admin = { id: 'u1', name: 'Olu Adeyemi', email: 'olu@example.com', role: 'ADMIN', status: 'ACTIVE' };
const teachers = { content: [{ id: 't1', name: 'Mira Chen', role: 'TEACHER' }] };
const longTitle = 'W'.repeat(80);
const item = {
  id: 'k1',
  title: longTitle,
  description: 'A small bowl from a ball of clay.',
  startAt: '2030-01-15T23:30:00Z',
  startLocal: '2030-01-15T18:30',
  endAt: '2030-01-16T01:30:00Z',
  durationMinutes: 120,
  teacherId: 't1',
  teacherName: 'Mira Chen',
  promotionCutoff: '2030-01-15T21:30:00Z',
  capacity: 8,
  priceUsd: '45.00',
  status: 'SCHEDULED',
  confirmedCount: 0,
  waitingCount: 0,
  hasHistory: false,
  timeLocked: false,
  started: false,
  version: 1,
};

test.describe('back office', () => {
  test.beforeEach(async ({ page }) => {
    await page.route('**/api/v1/auth/me', (route) => route.fulfill({ json: admin }));
    await page.route('**/api/v1/staff/teachers', (route) => route.fulfill({ json: teachers }));
    await page.route(/\/api\/v1\/staff\/classes(\?|$)/, (route) =>
      route.fulfill({ json: { content: [], page: { number: 0, size: 10, totalElements: 0, totalPages: 0 } } }),
    );
    await page.route('**/api/v1/staff/classes/k1', (route) => route.fulfill({ headers: { etag: '"1"' }, json: item }));
  });

  test('a copied title without spaces never widens a narrow page', { tag: ['@US-13', '@a11y'] }, async ({ page }) => {
    for (const width of [320, 390, 1280]) {
      await page.setViewportSize({ width, height: 800 });
      await page.goto('/office/classes/new?copyOf=k1');
      await expect(page.getByRole('main')).toContainText('Copied from');
      const overflow = await page
        .locator('main')
        .evaluate((main) => main.parentElement!.scrollWidth - main.parentElement!.clientWidth);
      expect(overflow, `${width}px`).toBeLessThanOrEqual(0);
    }
  });

  test(
    'in a short window at 200% text a focused field is not behind the top bar',
    { tag: ['@US-12', '@a11y'] },
    async ({ page }) => {
      await page.setViewportSize({ width: 320, height: 256 });
      await page.goto('/office/classes/k1/edit');
      const teacher = page.getByLabel('Teacher');
      await expect(teacher).toBeVisible();
      await page.evaluate(() => (document.documentElement.style.fontSize = '200%'));
      await page.getByLabel('Description').focus();
      await page.keyboard.press('Tab');
      await expect(teacher).toBeFocused();
      await expect(teacher).toBeInViewport({ ratio: 0.99 });
      // Nothing lies over its middle.
      expect(
        await teacher.evaluate((field) => {
          const box = field.getBoundingClientRect();
          const top = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
          return top !== null && field.closest('mat-form-field')!.contains(top);
        }),
      ).toBe(true);
    },
  );

  test('Back, then "Keep editing", leaves the history as it was', { tag: ['@US-08', '@a11y'] }, async ({ page }) => {
    await page.goto('/office/classes');
    await page.getByRole('link', { name: 'Create a class' }).first().click();
    await page.getByLabel('Title').fill('Pinch pots');
    const dialog = page.getByRole('dialog', { name: 'Leave without saving?' });
    for (let turn = 0; turn < 3; turn++) {
      await page.goBack();
      await expect(dialog, `Back number ${turn + 1}`).toBeVisible();
      await dialog.getByRole('button', { name: 'Keep editing' }).click();
      await expect(dialog).toBeHidden();
      await expect(page).toHaveURL(/\/office\/classes\/new$/);
      await expect(page.getByLabel('Title')).toHaveValue('Pinch pots');
    }
    await page.goBack();
    await dialog.getByRole('button', { name: 'Leave' }).click();
    await expect(page).toHaveURL(/\/office\/classes$/);
  });

  const row = (number: number) => ({
    ...item,
    id: `p${number}`,
    title: `Class ${number}`,
  });
  const pages = (url: string) => {
    const number = Number(new URL(url).searchParams.get('page'));
    const size = Number(new URL(url).searchParams.get('size'));
    const content = Array.from({ length: Math.min(size, 27 - number * size) }, (_, i) => row(number * size + i + 1));
    return { content, page: { number, size, totalElements: 27, totalPages: Math.ceil(27 / size) } };
  };

  test(
    'the pager keeps the keyboard in the list, and the form and Back return to the page',
    { tag: ['@US-11', '@a11y'] },
    async ({ page, browserName, expectAccessible }) => {
      await page.route(/\/api\/v1\/staff\/classes\?/, (route) => route.fulfill({ json: pages(route.request().url()) }));
      await page.goto('/office/classes');
      const next = page.getByRole('button', { name: 'Next page' });
      await next.focus();
      await page.keyboard.press('Enter');
      const first = page.getByRole('link', { name: 'Class 11', exact: true });
      await expect(first).toBeFocused();
      await expect(first).toBeInViewport();
      await expect(page).toHaveURL(/\/office\/classes\?page=2$/);
      await expect(page.locator('.cdk-live-announcer-element')).toHaveText('Page 2 of 3: classes 11 to 20 of 27');
      // Reading goes on from there.
      await page.keyboard.press(tabKey(browserName));
      await expect(page.locator(':focus')).toHaveAccessibleName(/Actions for Class 11|Class 12/);
      await expectAccessible();

      await page.goBack();
      await expect(page.getByRole('link', { name: 'Class 1', exact: true })).toBeVisible();
      await page.goForward();
      await page.route('**/api/v1/staff/classes/p11', (route) =>
        route.fulfill({ headers: { etag: '"1"' }, json: { ...item, ...row(11) } }),
      );
      await page.getByRole('button', { name: 'Actions for Class 11' }).click();
      await page.getByRole('menuitem', { name: 'Edit' }).click();
      await page.getByRole('button', { name: 'Cancel' }).click();
      await expect(page).toHaveURL(/\/office\/classes\?page=2$/);
      await expect(page.getByRole('link', { name: 'Class 11', exact: true })).toBeVisible();
      await expect(page.getByRole('heading', { level: 1, name: 'Classes' })).toBeFocused();
    },
  );

  test(
    'after a delete the result has the focus, also when its page goes with it',
    { tag: ['@US-14', '@AC-14.1', '@a11y'] },
    async ({ page, expectAccessible }) => {
      let total = 11;
      await page.route(/\/api\/v1\/staff\/classes\?/, (route) => {
        const url = new URL(route.request().url());
        const number = Number(url.searchParams.get('page'));
        const size = Number(url.searchParams.get('size'));
        const all = Array.from({ length: total }, (_, i) => row(i + 1));
        const content = all.slice(number * size, (number + 1) * size);
        return route.fulfill({
          json: { content, page: { number, size, totalElements: total, totalPages: Math.ceil(total / size) } },
        });
      });
      await page.route('**/api/v1/staff/classes/p11', (route) => {
        if (route.request().method() === 'DELETE') {
          total = 10;
          return route.fulfill({ status: 204 });
        }
        return route.fulfill({ headers: { etag: '"1"' }, json: { ...item, ...row(11) } });
      });
      await page.goto('/office/classes?page=2');
      await page.getByRole('button', { name: 'Actions for Class 11' }).click();
      await page.getByRole('menuitem', { name: 'Delete' }).click();
      await page.getByRole('dialog').getByRole('button', { name: 'Delete class' }).click();
      await expect(page).toHaveURL(/\/office\/classes$/);
      await expect(page.getByRole('link', { name: 'Class 1', exact: true })).toBeVisible();
      await expect(page.locator(':focus')).toHaveText('Class 11 deleted.');
      await expectAccessible();
    },
  );
});
