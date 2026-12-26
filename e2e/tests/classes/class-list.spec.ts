import { expect, isHandset, signInAs, signInAsAdmin, test } from '../../fixtures';
import { ADMIN_STATE, activeStaff, createClass, studioDateIn, uniqueName, uniqueTitle } from '../../support/api';
import { listItem, listPage, listedClass } from '../../support/class-list';

const LIST = /\/api\/v1\/staff\/classes\?/;

test(
  'a teacher who signs in sees the class list',
  { tag: ['@US-02', '@AC-02.1', '@smoke', '@a11y'] },
  async ({ page, baseURL, expectAccessible }) => {
    const teacher = await activeStaff(baseURL!, uniqueName('Lands', 'Zed'));
    await signInAs(page, teacher.email);
    await expect(page).toHaveURL(/\/office\/classes$/);
    await expect(page).toHaveTitle('Classes | Fig Street Pottery back office');
    await expect(page.getByRole('link', { name: 'Create a class' }).first()).toBeVisible();
    await expectAccessible();
  },
);

test.describe('US-11 the class list', () => {
  test.use({ storageState: ADMIN_STATE });

  // Stubbed: nothing can book a seat or wait yet (2a), and no class can be created in the past.
  test(
    'shows how full each class is, with recent classes on their own tab',
    { tag: ['@US-11', '@AC-11.1', '@a11y'] },
    async ({ page, expectAccessible }) => {
      await page.clock.setFixedTime(new Date('2027-01-07T15:00:00Z'));
      const ended = listItem({
        id: 'k2',
        title: 'Glazing workshop',
        startAt: '2027-01-05T23:30:00Z',
        confirmedCount: 3,
        waitingCount: 0,
        started: true,
      });
      const upcoming = [listItem(), listItem({ id: 'k3', title: 'Pinch pots', startAt: '2027-01-16T15:00:00Z' })];
      await page.route(LIST, (route) =>
        route.fulfill({ json: listPage(route.request().url().includes('RECENT') ? [ended] : upcoming) }),
      );
      await page.goto('/office/classes');

      const rows = page.locator('tr[mat-row], li.card');
      await expect(rows).toHaveCount(2);
      await expect(rows.first()).toContainText('Wheel throwing basics');
      await expect(rows.first()).toContainText('8 / 8 booked');
      await expect(rows.first()).toContainText('2 waiting');
      await expect(rows.first()).toContainText('Full');
      await expectAccessible();

      const tab = page.getByRole('link', { name: 'Last 30 days (1)' });
      await tab.click();
      await expect(rows).toHaveCount(1);
      await expect(rows).toContainText('Glazing workshop');
      await expect(rows).toContainText('Ended');
      await expect(page).toHaveURL(/period=recent/);
      // Focus stays on the tab that was chosen.
      await expect(page.getByRole('link', { name: 'Last 30 days (1)' })).toBeFocused();
      await expectAccessible();
    },
  );

  test(
    'says there are no classes yet and offers to create one',
    { tag: ['@US-11', '@AC-11.3', '@a11y'] },
    async ({ page, expectAccessible }) => {
      await page.route(LIST, (route) => route.fulfill({ json: listPage([]) }));
      await page.goto('/office/classes');
      const empty = page.getByRole('status').filter({ hasText: 'No classes yet' });
      await expect(empty).toBeVisible();
      await expectAccessible();
      await empty.getByRole('link', { name: 'Create a class' }).click();
      await expect(page.getByRole('heading', { level: 1, name: 'Create a class' })).toBeFocused();
    },
  );

  test.describe('a failed load', () => {
    test.use({ expectedHttpErrors: [500] });

    test('offers to try again', { tag: ['@US-11', '@a11y'] }, async ({ page, expectAccessible }) => {
      let failing = true;
      await page.route(LIST, (route) =>
        failing ? route.fulfill({ status: 500, json: {} }) : route.fulfill({ json: listPage([listItem()]) }),
      );
      await page.goto('/office/classes');
      await expect(page.getByRole('alert')).toContainText('We couldn’t load the classes');
      await expectAccessible();
      failing = false;
      await page.getByRole('button', { name: 'Try again' }).click();
      await expect(page.getByText('8 / 8 booked')).toBeVisible();
    });
  });

  test('a long title fits at 320px with 200% text and in a short window', { tag: ['@a11y'] }, async ({ page }) => {
    await page.route(LIST, (route) =>
      route.fulfill({ json: listPage([listItem({ title: 'Wheelthrowing'.repeat(6), teacherName: 'M'.repeat(100) })]) }),
    );
    for (const [width, height] of [
      [320, 640],
      [320, 256],
      [1280, 400],
    ]) {
      await page.setViewportSize({ width, height });
      await page.goto('/office/classes');
      await page.evaluate(() => (document.documentElement.style.fontSize = '200%'));
      await expect(page.getByText('8 / 8 booked')).toBeAttached();
      const overflow = await page.evaluate(() => {
        const main = document.querySelector('main')!;
        const content = main.closest('mat-sidenav-content') ?? document.documentElement;
        return content.scrollWidth - content.clientWidth;
      });
      expect(overflow, `${width}x${height}`).toBeLessThanOrEqual(0);
    }
  });
});

test.describe('US-14 delete a class', () => {
  test.use({ storageState: ADMIN_STATE });

  test(
    'deletes a class nobody has booked, after asking; it leaves the list and the schedule',
    { tag: ['@US-14', '@AC-14.1', '@a11y'] },
    async ({ page, baseURL, expectAccessible }) => {
      const item = await createClass(baseURL!, { title: uniqueTitle('Pinch pots'), date: studioDateIn(2) });
      await page.goto('/office/classes');
      const row = await listedClass(page, item.title);
      const actions = row.getByRole('button', { name: `Actions for ${item.title}` });
      await actions.click();
      await page.getByRole('menuitem', { name: 'Delete' }).click();
      const dialog = page.getByRole('dialog', { name: `Delete ${item.title}?` });
      await expect(dialog).toContainText('Nobody has booked it');
      await expect(dialog.getByRole('button', { name: 'Keep class' })).toBeFocused();
      await expectAccessible();
      // Escape leaves the class alone and returns to the button that was pressed (handset and desktop).
      await page.keyboard.press('Escape');
      await expect(dialog).toBeHidden();
      if (!isHandset(page)) await expect(actions).toBeFocused();

      await actions.click();
      await page.getByRole('menuitem', { name: 'Delete' }).click();
      await dialog.getByRole('button', { name: 'Delete class' }).click();
      await expect(dialog).toBeHidden();
      await expect(page.getByText(`${item.title} deleted.`)).toBeVisible();
      await expect(row).toHaveCount(0);
      const gone = await page.request.get(`/api/v1/classes/${item.id}`);
      expect(gone.status()).toBe(404);
    },
  );

  // Stubbed: the history, and the refusal to delete, are the server's.
  test(
    'refuses a class that has had a booking, and offers to cancel it',
    { tag: ['@US-14', '@AC-14.2', '@a11y'] },
    async ({ page, expectAccessible }) => {
      await page.route(LIST, (route) =>
        route.fulfill({ json: listPage([listItem({ confirmedCount: 0, waitingCount: 0 })]) }),
      );
      await page.route('**/api/v1/staff/classes/11111111-1111-4111-8111-111111111111', (route) =>
        route.fulfill({
          json: {
            hasHistory: true,
            title: 'Wheel throwing basics',
            startAt: '2027-01-12T23:30:00Z',
            confirmedCount: 0,
            waitingCount: 0,
            status: 'SCHEDULED',
            started: false,
          },
          headers: { ETag: '"1"' },
        }),
      );
      await page.goto('/office/classes');
      await page.getByRole('button', { name: 'Actions for Wheel throwing basics' }).click();
      await page.getByRole('menuitem', { name: 'Delete' }).click();
      const dialog = page.getByRole('dialog');
      await expect(dialog).toContainText('has had a booking or a waitlist entry, so it can’t be deleted');
      await expect(dialog.getByRole('button', { name: 'Delete class' })).toHaveCount(0);
      await expectAccessible();
      await dialog.getByRole('button', { name: 'Cancel class' }).press('Enter');
      await expect(page.getByRole('dialog', { name: 'Cancel Wheel throwing basics?' })).toContainText(
        'Nobody is booked or waiting, so nobody will be emailed.',
      );
      await expectAccessible();
    },
  );

  test.describe('a lost answer', () => {
    test.use({ expectedHttpErrors: [503] });

    test(
      'claims nothing while the class is still there',
      { tag: ['@US-14', '@a11y'] },
      async ({ page, baseURL, expectAccessible }) => {
        const item = await createClass(baseURL!, { title: uniqueTitle('Coil vessels'), date: studioDateIn(2) });
        await page.route(`**/api/v1/staff/classes/${item.id}`, (route) =>
          route.request().method() === 'DELETE' ? route.fulfill({ status: 503, json: {} }) : route.continue(),
        );
        await page.goto('/office/classes');
        const row = await listedClass(page, item.title);
        await row.getByRole('button', { name: `Actions for ${item.title}` }).click();
        await page.getByRole('menuitem', { name: 'Delete' }).click();
        const dialog = page.getByRole('dialog');
        await dialog.getByRole('button', { name: 'Delete class' }).click();
        await expect(dialog).toContainText(`We couldn’t confirm whether ${item.title} was deleted.`);
        await expectAccessible();
      },
    );
  });
});

/** Stubbed session: there are no customer accounts before 2a. The server's own refusal is a backend test. */
test(
  'a customer is refused the class list, the forms and their data',
  {
    tag: [
      '@US-02',
      '@US-11',
      '@US-12',
      '@US-13',
      '@US-14',
      '@AC-02.5',
      '@AC-11.4',
      '@AC-12.5',
      '@AC-13.3',
      '@AC-14.3',
      '@a11y',
    ],
  },
  async ({ page, expectAccessible }) => {
    await page.route('**/api/v1/auth/me', (route) =>
      route.fulfill({ json: { id: 'c1', name: 'Ana Ruiz', email: 'ana@example.com', role: 'CUSTOMER' } }),
    );
    const staffRequests: string[] = [];
    page.on('request', (request) => {
      if (request.url().includes('/api/v1/staff/')) staffRequests.push(request.url());
    });
    const id = '11111111-1111-4111-8111-111111111111';
    for (const path of ['/office/classes', `/office/classes/${id}/edit`, `/office/classes/new?copyOf=${id}`]) {
      await page.goto(path);
      await expect(page.getByRole('heading', { level: 1, name: 'You don’t have access to this page' })).toBeVisible();
    }
    await expectAccessible();
    expect(staffRequests).toEqual([]);
  },
);
