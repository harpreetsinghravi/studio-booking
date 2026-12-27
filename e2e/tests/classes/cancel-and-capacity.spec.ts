import type { Page, Route } from '@playwright/test';
import { NOW, problem } from '../../support/booking-stubs';
import { listItem, listPage } from '../../support/class-list';
import { expectInWindow, expectNoSidewaysScroll } from '../../support/layout';
import { ROSTER_PATH, stubRoster } from '../../support/roster-stubs';
import { expect, test } from '../../fixtures';

// US-30 and US-31 in the states a browser can't make a real server produce. The API is stubbed to the contract; the
// seats, the cut-off and the emails are the server's and are tested there.

const dialog = (page: Page) => page.getByRole('dialog');
const cancelClass = (page: Page) => page.getByRole('button', { name: 'Cancel class', exact: true });
const keep = (page: Page) => dialog(page).getByRole('button', { name: 'Keep class' });
const confirm = (page: Page) => dialog(page).getByRole('button', { name: 'Cancel class' });
const outcome = (page: Page) => page.getByRole('group', { name: /class cancelled/i });
/** For a moment after a question opens or changes nothing the pointer does counts (a double click). */
const settled = (page: Page) => expect(page.locator('app-cancel-class-dialog')).not.toHaveClass(/(^| )opening( |$)/);

test.beforeEach(({ page }) => page.clock.setFixedTime(NOW));

test.describe('US-31 cancel a class', () => {
  test(
    'asks who will be emailed, the safe answer first, then says what was done',
    { tag: ['@US-31', '@AC-31.1', '@a11y'] },
    async ({ page, expectAccessible }) => {
      const stubs = await stubRoster(page, { waiting: 2 });
      await page.goto(ROSTER_PATH);
      await expect(page.getByRole('main')).toContainText('Waiting');
      await expectAccessible();
      await expectNoSidewaysScroll(page, 'a roster with "Cancel class"');
      await cancelClass(page).press('Enter');
      await expect(dialog(page)).toContainText('2 booked and 2 waiting people will be emailed.');
      await expect(dialog(page)).toContainText('They lose their seats and waitlist places. This can’t be undone.');
      await expect(page.getByRole('dialog', { name: 'Cancel Pinch pots?' })).toBeVisible();
      await expect(keep(page)).toBeFocused();
      await expectAccessible();
      await expectNoSidewaysScroll(page, 'the question');
      await settled(page);
      await keep(page).press('Enter');
      await expect(dialog(page)).toHaveCount(0);
      await expect(cancelClass(page)).toBeFocused();
      expect(stubs.classCancels).toBe(0);
      await cancelClass(page).press('Enter');
      await settled(page);
      await confirm(page).press('Enter');
      await expect(outcome(page)).toContainText('Pinch pots is cancelled. 4 people were emailed.');
      await expect(outcome(page)).toBeFocused();
      await expect(page.getByRole('heading', { name: 'Booked when the class was cancelled (2)' })).toBeVisible();
      await expect(page.getByRole('main')).toContainText('Ana Ruiz');
      await expect(page.getByRole('term').filter({ hasText: /Seats|Waiting/ })).toHaveCount(0);
      await expect(cancelClass(page)).toHaveCount(0);
      await expect(page.getByRole('link', { name: 'Edit class' })).toHaveCount(0);
      expect(stubs.classCancels).toBe(1);
      await expectAccessible();
      await expectNoSidewaysScroll(page, 'cancelled');
    },
  );

  test('a double click neither answers nor closes the question', { tag: ['@US-31'] }, async ({ page }) => {
    const stubs = await stubRoster(page);
    await page.goto(ROSTER_PATH);
    await cancelClass(page).dblclick();
    await expect(dialog(page)).toContainText('2 booked people will be emailed.');
    expect(stubs.classCancels).toBe(0);
  });

  test(
    'says in words that it is checking who is booked',
    { tag: ['@US-31', '@a11y'] },
    async ({ page, expectAccessible }) => {
      await stubRoster(page);
      await page.route('**/api/v1/staff/classes/k1', () => new Promise(() => {})); // never answered
      await page.goto(ROSTER_PATH);
      await cancelClass(page).press('Enter');
      await expect(dialog(page).getByRole('status')).toContainText('Checking who is booked…');
      await expectAccessible();
    },
  );

  test(
    'asks again when somebody has joined since the question',
    { tag: ['@US-31', '@AC-31.1', '@a11y'] },
    async ({ page, expectAccessible }) => {
      const stubs = await stubRoster(page, { waiting: 1 });
      await page.goto(ROSTER_PATH);
      await cancelClass(page).press('Enter');
      await expect(dialog(page)).toContainText('2 booked and 1 waiting people');
      stubs.waiting = 2;
      await settled(page);
      await confirm(page).press('Enter');
      await expect(dialog(page)).toContainText('The numbers changed. Before: 2 booked, 1 waiting.');
      await expect(dialog(page)).toContainText('2 booked and 2 waiting people');
      expect(stubs.classCancels).toBe(0);
      await expectAccessible();
    },
  );

  test.describe('a lost answer', () => {
    test.use({ expectedHttpErrors: [500, 503] });

    test(
      'is "not sure", also after the next press is refused, until the class reads cancelled',
      { tag: ['@US-31', '@a11y'] },
      async ({ page, expectAccessible }) => {
        const stubs = await stubRoster(page);
        const cancels = stubs.cancelClass;
        stubs.cancelClass = (route: Route) => route.fulfill({ status: 500, json: {} });
        await page.goto(ROSTER_PATH);
        await cancelClass(page).press('Enter');
        await settled(page);
        await confirm(page).press('Enter');
        const said = dialog(page).getByRole('alert');
        await expect(said).toContainText('We’re not sure whether Pinch pots was cancelled.');
        // D2: it may be cancelled already, so nothing is promised about it.
        await expect(said).toContainText(
          'If Pinch pots wasn’t cancelled, trying again cancels it and emails 2 booked people.',
        );
        await expect(dialog(page)).not.toContainText(/will be emailed|can’t be undone/);
        // Said once, by the dialog: no general "something went wrong" beside it.
        await expect(page.locator('mat-snack-bar-container')).toHaveCount(0);
        await expectAccessible();
        await expectNoSidewaysScroll(page, 'not sure');
        stubs.cancelClass = (route: Route) => problem(route, 503, 'busy');
        await dialog(page).getByRole('button', { name: 'Try again' }).press('Enter');
        await expect(said).toContainText('The booking system is busy.');
        await expect(said).toContainText('We’re not sure whether');
        await expect(said).not.toContainText('was not cancelled');
        // The first request lands after all.
        stubs.cancelClass = cancels;
        Object.assign(stubs, { status: 'CANCELLED', bookings: [] });
        await dialog(page).getByRole('button', { name: 'Try again' }).press('Enter');
        await expect(outcome(page)).toContainText('Anyone who was booked or waiting is emailed.');
        expect(stubs.classCancels).toBe(2);
      },
    );
  });

  test.describe('refused', () => {
    test.use({ expectedHttpErrors: [422] });

    test(
      'a class that has started meanwhile',
      { tag: ['@US-31', '@AC-31.3', '@a11y'] },
      async ({ page, expectAccessible }) => {
        const stubs = await stubRoster(page);
        stubs.cancelClass = (route: Route) => {
          stubs.started = true;
          return problem(route, 422, 'class-started');
        };
        await page.goto(ROSTER_PATH);
        await cancelClass(page).press('Enter');
        await settled(page);
        await confirm(page).press('Enter');
        await expect(dialog(page)).toContainText('Pinch pots has started, so it can’t be cancelled.');
        await expect(confirm(page)).toHaveCount(0);
        await expectAccessible();
        await dialog(page).getByRole('button', { name: 'Close' }).press('Enter');
        await expect(page.getByRole('main')).toContainText('it can’t be edited, cancelled or booked into');
        await expect(cancelClass(page)).toHaveAttribute('aria-disabled', 'true');
        // The button that asked has gone: the focus is on the page's heading, not lost (Q1).
        await expect(page.getByRole('heading', { level: 1 })).toBeFocused();
        await expectAccessible();
      },
    );

    for (const [when, answered] of [
      ['the refusal has come', true],
      ['the cancellation is still being sent', false],
    ] as const) {
      test(
        `the focus is kept when closed after ${when}, before the class is read again`,
        { tag: ['@US-31'] },
        async ({ page }) => {
          const stubs = await stubRoster(page);
          let release: () => void = () => {};
          const held = new Promise<void>((resolve) => (release = resolve));
          stubs.cancelClass = async (route: Route) => {
            stubs.started = true;
            if (!answered) await held;
            return problem(route, 422, 'class-started');
          };
          await page.goto(ROSTER_PATH);
          await cancelClass(page).press('Enter');
          await settled(page);
          await page.route('**/api/v1/staff/classes/*/roster', async (route) => {
            await held;
            return route.fallback();
          });
          const sent = page.waitForRequest('**/api/v1/staff/classes/*/cancel');
          await confirm(page).press('Enter');
          await sent;
          if (answered) await expect(dialog(page)).toContainText('has started, so it can’t be cancelled.');
          await dialog(page).getByRole('button', { name: 'Close' }).press('Enter');
          await expect(cancelClass(page)).toBeFocused();
          release();
          await expect(cancelClass(page)).toHaveAttribute('aria-disabled', 'true');
          await expect(page.getByRole('heading', { level: 1 })).toBeFocused();
        },
      );
    }

    test('from the list, whose row has gone', { tag: ['@US-31', '@AC-31.3'] }, async ({ page }) => {
      const stubs = await stubRoster(page);
      const rows = () => (stubs.started ? [] : [listItem({ id: 'k1', title: 'Pinch pots' })]);
      await page.route(/\/api\/v1\/staff\/classes(\?|$)/, (route) => route.fulfill({ json: listPage(rows()) }));
      stubs.cancelClass = (route: Route) => {
        stubs.started = true;
        return problem(route, 422, 'class-started');
      };
      await page.goto('/office/classes');
      await page.getByRole('button', { name: 'Actions for Pinch pots' }).click();
      await page.getByRole('menuitem', { name: 'Cancel class' }).press('Enter');
      await settled(page);
      await confirm(page).press('Enter');
      await expect(dialog(page)).toContainText('has started, so it can’t be cancelled.');
      await dialog(page).getByRole('button', { name: 'Close' }).press('Enter');
      await expect(page.getByRole('button', { name: 'Actions for Pinch pots' })).toHaveCount(0);
      await expect(page.getByRole('heading', { level: 1, name: 'Classes' })).toBeFocused();
    });
  });

  test(
    'from the class list: the row’s menu, the result said first',
    { tag: ['@US-31', '@AC-31.1', '@a11y'] },
    async ({ page, expectAccessible }) => {
      await stubRoster(page);
      let cancelled = false;
      // Once cancelled, the list is not answered for again: the row has to say so without it (D4).
      await page.route(/\/api\/v1\/staff\/classes(\?|$)/, (route) =>
        cancelled
          ? new Promise(() => {})
          : route.fulfill({ json: listPage([listItem({ id: 'k1', title: 'Pinch pots' })]) }),
      );
      await page.route('**/api/v1/staff/classes/k1/cancel', (route) => {
        cancelled = true;
        return route.fulfill({
          json: { classId: 'k1', status: 'CANCELLED', cancelledBookings: 2, cancelledWaitlistEntries: 0 },
        });
      });
      await page.goto('/office/classes');
      await page.getByRole('button', { name: 'Actions for Pinch pots' }).click();
      await page.getByRole('menuitem', { name: 'Cancel class' }).press('Enter');
      await expect(dialog(page)).toContainText('2 booked people will be emailed.');
      await settled(page);
      await confirm(page).press('Enter');
      const said = page.getByText('Pinch pots is cancelled. 2 people were emailed.', { exact: true });
      await expect(said).toBeFocused();
      // The counts are still the old ones (8 of 8, 2 waiting): the status is what says it.
      await expect(page.locator('tr[mat-row] app-status-chip')).toHaveText('Cancelled');
      await expectAccessible();
    },
  );
});

test(
  'a delete that is refused offers to cancel the class instead',
  { tag: ['@US-14', '@AC-14.2', '@a11y'] },
  async ({ page, expectAccessible }) => {
    const stubs = await stubRoster(page, { bookings: [] });
    await page.route(/\/api\/v1\/staff\/classes(\?|$)/, (route) =>
      route.fulfill({
        json: listPage([listItem({ id: 'k1', title: 'Pinch pots', confirmedCount: 0, waitingCount: 0 })]),
      }),
    );
    await page.route('**/api/v1/staff/classes/k1', (route) =>
      route.fulfill({
        json: {
          title: 'Pinch pots',
          startAt: '2027-01-16T15:00:00Z',
          confirmedCount: 0,
          waitingCount: 0,
          status: 'SCHEDULED',
          started: false,
          hasHistory: true,
        },
      }),
    );
    await page.goto('/office/classes');
    await page.getByRole('button', { name: 'Actions for Pinch pots' }).click();
    await page.getByRole('menuitem', { name: 'Delete' }).press('Enter');
    await expect(dialog(page)).toContainText('so it can’t be deleted. You can cancel it instead.');
    await expectAccessible();
    await expectNoSidewaysScroll(page, 'delete refused');
    // D3: the safe answer is the filled button, and has the focus's first stop.
    await expect(dialog(page).getByRole('button', { name: 'Keep class' })).toHaveClass(/mat-mdc-unelevated-button/);
    await expect(dialog(page).getByRole('button', { name: 'Cancel class' })).toHaveClass(/mat-mdc-outlined-button/);
    await dialog(page).getByRole('button', { name: 'Cancel class' }).press('Enter');
    await expect(page.getByRole('dialog', { name: 'Cancel Pinch pots?' })).toContainText(
      'Nobody is booked or waiting, so nobody will be emailed.',
    );
    expect(stubs.classCancels).toBe(0);
    await expectAccessible();
  },
);

test(
  'at 320 px with 200% text the question starts on screen with the focus on it',
  { tag: ['@US-31', '@a11y'] },
  async ({ page }) => {
    await stubRoster(page, { waiting: 2 });
    await page.setViewportSize({ width: 320, height: 640 });
    await page.goto(ROSTER_PATH);
    await page.evaluate(() => (document.documentElement.style.fontSize = '200%'));
    await cancelClass(page).press('Enter');
    await expect(dialog(page)).toContainText('will be emailed');
    await expectInWindow(page, page.getByRole('heading', { name: 'Cancel Pinch pots?' }));
  },
);

test.describe('US-30 capacity', () => {
  test.use({ expectedHttpErrors: [422] });

  const id = 'k1';
  const item = (over: Record<string, unknown> = {}) => ({
    id,
    title: 'Pinch pots',
    description: 'A small bowl from a ball of clay.',
    startAt: '2027-01-16T15:00:00Z',
    startLocal: '2027-01-16T10:00',
    endAt: '2027-01-16T17:00:00Z',
    durationMinutes: 120,
    teacherId: 't1',
    teacherName: 'Mira Chen',
    capacity: 8,
    priceUsd: '35.00',
    status: 'SCHEDULED',
    confirmedCount: 8,
    waitingCount: 3,
    hasHistory: true,
    timeLocked: true,
    started: false,
    promotionCutoff: '2027-01-16T13:00:00Z',
    createdAt: '2027-01-01T00:00:00Z',
    updatedAt: '2027-01-01T00:00:00Z',
    version: 1,
    ...over,
  });

  async function openForm(page: Page, save: (route: Route) => Promise<unknown>) {
    const stubs = await stubRoster(page);
    let current = item();
    await page.route('**/api/v1/staff/teachers', (route) =>
      route.fulfill({ json: { content: [{ id: 't1', name: 'Mira Chen', role: 'TEACHER' }] } }),
    );
    await page.route(`**/api/v1/staff/classes/${id}`, (route) => {
      if (route.request().method() !== 'PUT') return route.fulfill({ headers: { ETag: '"1"' }, json: current });
      current = item({ capacity: 10, confirmedCount: 10, waitingCount: 1 });
      return save(route);
    });
    await page.goto(`/office/classes/${id}/edit`);
    await expect(page.getByLabel('Title')).toHaveValue('Pinch pots');
    return stubs;
  }

  test(
    'raising it says the counts of the saved class',
    { tag: ['@US-30', '@AC-30.1', '@a11y'] },
    async ({ page, expectAccessible }) => {
      await openForm(page, (route) =>
        route.fulfill({ json: item({ capacity: 10, confirmedCount: 10, waitingCount: 1 }) }),
      );
      await page.getByLabel('Capacity').fill('10');
      await page.getByRole('button', { name: 'Save changes' }).click();
      await expect(page.getByText('Capacity saved. 10 booked, 1 waiting.').first()).toBeVisible();
      await expect(page).toHaveURL(/\/office\/classes\/k1$/);
      await expectAccessible();
    },
  );

  test(
    'below the number booked it is refused at the field, with the lowest allowed',
    { tag: ['@US-30', '@AC-30.2', '@a11y'] },
    async ({ page, expectAccessible }) => {
      await openForm(page, (route) =>
        route.fulfill({
          status: 422,
          contentType: 'application/problem+json',
          json: {
            type: 'x/capacity-below-booked',
            title: 'x',
            status: 422,
            lowestAllowed: 8,
            detail: '8 people are booked. Lowest allowed: 8',
          },
        }),
      );
      await page.getByLabel('Capacity').fill('7');
      await page.getByRole('button', { name: 'Save changes' }).click();
      await expect(page.getByRole('alert').filter({ hasText: 'There is a problem' })).toContainText(
        'Capacity: 8 people are booked. Lowest allowed: 8',
      );
      await expect(page.getByLabel('Capacity')).toHaveAttribute('aria-invalid', 'true');
      await expect(page.getByRole('link', { name: 'Cancel this class' })).toBeVisible();
      await expectAccessible();
      await expectNoSidewaysScroll(page, 'capacity refused');
    },
  );
});
