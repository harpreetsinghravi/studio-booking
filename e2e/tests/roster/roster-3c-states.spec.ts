import type { Locator, Page } from '@playwright/test';
import { problem } from '../../support/booking-stubs';
import { listItem, listPage } from '../../support/class-list';
import { cancelledByCustomer, mine, stubMyBookings } from '../../support/my-bookings-stubs';
import { expectNoSidewaysScroll } from '../../support/layout';
import { CARA, MIRA, ROSTER_PATH, booked, stubRoster, waiter } from '../../support/roster-stubs';
import { expect, test } from '../../fixtures';

// US-32, US-33, US-24: the waitlist, attendance and booking for a customer, with the API stubbed to the contract; the
// teacher filter (change proposal 2, D2). The main paths against the real API are in roster-and-attendance.spec.ts.

test.beforeEach(({ page }) => page.clock.setFixedTime(new Date('2027-01-15T23:00:00Z')));

const dialog = (page: Page) => page.getByRole('dialog', { name: 'Book for a customer' });
const openDialog = async (page: Page) => {
  await page.getByRole('button', { name: 'Book for a customer' }).first().press('Enter');
  await expect(dialog(page).getByLabel('Find a customer')).toBeFocused();
  await expect(page.locator('app-book-for-customer-dialog')).not.toHaveClass(/(^| )opening( |$)/);
};
const choose = async (page: Page, query = 'car') => {
  await dialog(page).getByLabel('Find a customer').fill(query);
  await dialog(page)
    .getByRole('radio', { name: /Cara Diaz cara@example\.com/ })
    .press('Space');
};
const ana = () => booked('b1', 'Ana Ruiz', '555-0142');
const NAMES = [
  'Ana Ruiz',
  'Ben Okafor',
  'Cho Park',
  'Dee Novak',
  'Eli Stone',
  'Fay Wong',
  'Gus Adler',
  'Hana Kim',
  'Ivo Petrov',
  'Jun Mori',
  'Kai Ortiz',
  'Lea Brandt',
];
const twelve = () => NAMES.map((name, i) => booked(`b${i + 1}`, name, '555-0142'));

test.describe('US-32 the waitlist', () => {
  test.use({ expectedHttpErrors: [500] });

  test(
    'who waits, in order, with how to reach them; as cards on a handset',
    { tag: ['@US-32', '@AC-32.1', '@a11y'] },
    async ({ page, expectAccessible }) => {
      await stubRoster(page, {
        waitlist: [waiter('w1', 1, 'Ana Lee', '555-0101'), waiter('w2', 2, 'Ben Okafor')],
      });
      await page.goto(ROSTER_PATH);
      const table = page.getByRole('table', { name: 'Customers on the waitlist, in order' });
      await expect(table.getByRole('row')).toHaveText([/Position/, /^ ?1.*Ana Lee.*555-0101/, /^ ?2.*Ben Okafor/]);
      await expectAccessible();
      await page.setViewportSize({ width: 390, height: 844 });
      await expect(page.getByRole('heading', { level: 3, name: '1. Ana Lee' })).toBeVisible();
      await expectAccessible();
      await expectNoSidewaysScroll(page, 'roster with a waitlist');
    },
  );

  test(
    'says that it is loading, then that nobody is waiting',
    { tag: ['@US-32', '@AC-32.2', '@a11y'] },
    async ({ page, expectAccessible }) => {
      await stubRoster(page);
      let release = () => {};
      const held = new Promise<void>((resolve) => (release = resolve));
      await page.route('**/api/v1/staff/classes/k1/waitlist*', async (route) => {
        await held;
        await route.fallback();
      });
      await page.goto(ROSTER_PATH);
      await expect(page.getByText('Loading the waitlist…')).toBeVisible();
      await expectAccessible();
      release();
      await expect(page.getByRole('main')).toContainText('Nobody is waiting');
      await expectAccessible();
    },
  );

  test(
    'a waitlist that can’t be read says so and reads again',
    { tag: ['@US-32', '@a11y'] },
    async ({ page, expectAccessible }) => {
      await stubRoster(page);
      let fail = true;
      await page.route('**/api/v1/staff/classes/k1/waitlist*', (route) =>
        fail ? problem(route, 500, 'internal-error') : route.fallback(),
      );
      await page.goto(ROSTER_PATH);
      await expect(page.getByRole('heading', { name: 'We couldn’t load the waitlist' })).toBeVisible();
      await expectAccessible();
      fail = false;
      await page.getByRole('button', { name: 'Try again' }).press('Enter');
      await expect(page.getByRole('main')).toContainText('Nobody is waiting');
      await expect(page.getByRole('heading', { level: 2, name: /Waitlist/ })).toBeFocused();
    },
  );

  test(
    'on a cancelled class: who was waiting when it was cancelled',
    { tag: ['@US-32', '@AC-32.4', '@a11y'] },
    async ({ page, expectAccessible }) => {
      await stubRoster(page, { status: 'CANCELLED', waitlist: [waiter('w1', 1, 'Ana Lee', '555-0101')] });
      await page.goto(ROSTER_PATH);
      await expect(page.getByRole('heading', { name: 'Waiting when the class was cancelled (1)' })).toBeVisible();
      await expect(page.getByRole('row', { name: /Ana Lee/ })).toContainText('555-0101');
      await expectAccessible();
    },
  );
});

test.describe('US-33 attendance', () => {
  test.use({ expectedHttpErrors: [422, 500] });

  test(
    'marks by keyboard, says so, and a mark can be changed',
    { tag: ['@US-33', '@AC-33.1', '@AC-33.2', '@a11y'] },
    async ({ page, expectAccessible }) => {
      const stubs = await stubRoster(page, { started: true, bookings: [ana(), booked('b2', 'Ben Okafor')] });
      await page.goto(ROSTER_PATH);
      await expect(page.getByRole('main')).toContainText('teachers and admins can change a mark');
      const group = page.getByRole('radiogroup', { name: 'Attendance for Ana Ruiz' });
      await group.getByRole('radio', { name: 'Attended' }).press('Space');
      await expect(page.getByRole('status').filter({ hasText: 'Ana Ruiz marked Attended.' })).toBeVisible();
      await expect(group.getByRole('radio', { name: 'Attended' })).toBeChecked();
      await expect(group.getByRole('radio', { name: 'Attended' })).toBeFocused();
      await expectAccessible();
      await group.getByText('No-show').click();
      await expect(page.getByRole('status').filter({ hasText: 'Ana Ruiz marked No-show.' })).toBeVisible();
      expect(stubs.sent).toEqual(['b1 ATTENDED', 'b1 NO_SHOW']);
    },
  );

  test(
    'a choice made while a mark is being saved is sent after it; never two requests at once',
    { tag: ['@US-33', '@a11y'] },
    async ({ page, expectAccessible }) => {
      const stubs = await stubRoster(page, { started: true, bookings: [ana()] });
      const held: (() => void)[] = [];
      const save = stubs.mark;
      stubs.mark = async (route, id, value) => {
        await new Promise<void>((resolve) => held.push(resolve));
        return save(route, id, value);
      };
      await page.goto(ROSTER_PATH);
      const group = page.getByRole('radiogroup', { name: 'Attendance for Ana Ruiz' });
      const noShow = group.getByRole('radio', { name: 'No-show' });
      await group.getByRole('radio', { name: 'Attended' }).press('Space');
      await expect(page.getByText('Saving…')).toBeVisible();
      await expectAccessible();
      await page.keyboard.press('ArrowRight');
      // What is checked and what has the focus agree while the first is still on its way.
      await expect(noShow).toBeChecked();
      await expect(noShow).toBeFocused();
      await expect.poll(() => held.length).toBe(1);
      expect(stubs.sent).toEqual(['b1 ATTENDED']);
      held[0]();
      await expect.poll(() => held.length).toBe(2);
      await expect(noShow).toBeChecked();
      held[1]();
      await expect(page.getByRole('status').filter({ hasText: 'marked No-show.' })).toBeVisible();
      expect(stubs.sent).toEqual(['b1 ATTENDED', 'b1 NO_SHOW']);
    },
  );

  test(
    'the shown mark is sent again by a press or by Space, once for a double click',
    { tag: ['@US-33'] },
    async ({ page }) => {
      const stubs = await stubRoster(page, { started: true, bookings: [{ ...ana(), attendance: 'NO_SHOW' }] });
      await page.goto(ROSTER_PATH);
      const group = page.getByRole('radiogroup', { name: 'Attendance for Ana Ruiz' });
      const said = page.getByRole('status').filter({ hasText: 'marked No-show.' });
      // Slow enough that the first press is saved before the second click arrives.
      await group.getByText('No-show').dblclick({ delay: 300 });
      await expect(said).toBeAttached();
      await page.waitForTimeout(500);
      expect(stubs.sent).toEqual(['b1 NO_SHOW']);
      await group.getByRole('radio', { name: 'No-show' }).press('Space');
      await expect.poll(() => stubs.sent).toEqual(['b1 NO_SHOW', 'b1 NO_SHOW']);
    },
  );

  test(
    'a lost answer: not sure, and the radio shows what the server has; at 320px with large text in view',
    { tag: ['@US-33', '@a11y'] },
    async ({ page, expectAccessible }) => {
      await stubRoster(page, {
        started: true,
        bookings: [ana()],
        mark: (route) => problem(route, 500, 'internal-error'),
      });
      await page.setViewportSize({ width: 320, height: 568 });
      await page.goto(ROSTER_PATH);
      await page.evaluate(() => (document.documentElement.style.fontSize = '200%'));
      const group = page.getByRole('radiogroup', { name: 'Attendance for Ana Ruiz' });
      await group.getByRole('radio', { name: 'Attended' }).press('Space');
      // Said with the person, under the buttons; the focus stays on what was pressed.
      const card = page.getByRole('listitem').filter({ has: group });
      const message = card.getByRole('status').filter({ hasText: 'We’re not sure yet' });
      await expect(message).toContainText('Ana Ruiz still shows as Not marked.');
      await expect(group.getByRole('radio', { name: 'Attended' })).toBeFocused();
      await expect(group.getByRole('radio', { name: 'Attended' })).not.toBeChecked();
      await expectAccessible();
      await expectNoSidewaysScroll(page, 'a mark without an answer');
    },
  );

  test.describe('nothing moves', () => {
    test.use({ expectedHttpErrors: [503] });
    // 1100 to 1247: the table, with the two marks stacked.
    for (const width of [390, 1100, 1200, 1247, 1280]) {
      test(
        `nothing moves while marking, also when another person’s message appears, at ${width}px`,
        { tag: ['@US-33', '@a11y'] },
        async ({ page, expectAccessible }) => {
          await page.setViewportSize({ width, height: 844 });
          const stubs = await stubRoster(page, { started: true, capacity: 12, bookings: twelve() });
          const held = new Map<string, () => Promise<unknown>>();
          const save = stubs.mark;
          stubs.mark = (route, id, value) =>
            new Promise((resolve) =>
              held.set(id, async () =>
                resolve(await (id === 'b2' ? problem(route, 503, 'busy') : save(route, id, value))),
              ),
            );
          await page.goto(ROSTER_PATH);
          const marks = (name: string) => page.getByRole('radiogroup', { name: `Attendance for ${name}` });
          /** Where the buttons of the person being marked, and of the one below, are in the window. */
          const places = async () =>
            Promise.all(
              ['Eli Stone', 'Fay Wong'].flatMap((name) =>
                ['Attended', 'No-show'].map(async (label) => {
                  const index = label === 'Attended' ? 0 : 1;
                  const box = await marks(name).locator('.segment').nth(index).boundingBox();
                  return [Math.round(box!.x), Math.round(box!.y), Math.round(box!.width), Math.round(box!.height)];
                }),
              ),
            );
          await marks('Ben Okafor').getByText('Attended').click();
          await marks('Eli Stone').evaluate((element) =>
            element.scrollIntoView({ block: 'center', behavior: 'instant' }),
          );
          const before = await places();
          await marks('Eli Stone').getByText('Attended').click();
          await expect(page.getByText('Saving…')).toHaveCount(2);
          expect(await places(), 'while saving').toEqual(before);
          await expect.poll(() => held.size).toBe(2);
          await held.get('b2')!();
          await expect(page.getByText('The booking system is busy. Ben Okafor')).toBeAttached();
          expect(await places(), 'as a message appears above').toEqual(before);
          await expectAccessible();
          await held.get('b5')!();
          await expect(page.getByRole('status').filter({ hasText: 'Eli Stone marked Attended.' })).toBeAttached();
          await expect(page.getByText('Saving…')).toHaveCount(0);
          expect(await places(), 'once saved').toEqual(before);
          await expect(marks('Eli Stone').getByRole('radio', { name: 'Attended' })).toBeChecked();
          // Side by side, in the card and in the wide table (D4).
          const [attended, noShow] = await places();
          if (width < 1100 || width >= 1248) expect(noShow[1]).toBe(attended[1]);
        },
      );
    }
  });

  test.describe('the scroll correction', () => {
    test.use({ expectedHttpErrors: [503] });
    test('leaves the page alone when the buttons pressed are off screen', { tag: ['@US-33'] }, async ({ page }) => {
      await page.setViewportSize({ width: 390, height: 844 });
      const stubs = await stubRoster(page, { started: true, capacity: 12, bookings: twelve() });
      const held = new Map<string, () => Promise<unknown>>();
      stubs.mark = (route, id) =>
        new Promise((resolve) => held.set(id, async () => resolve(await problem(route, 503, 'busy'))));
      await page.goto(ROSTER_PATH);
      const marks = (name: string) => page.getByRole('radiogroup', { name: `Attendance for ${name}` });
      await marks('Ben Okafor').getByText('Attended').click();
      await marks('Hana Kim').getByText('Attended').click();
      await expect.poll(() => held.size).toBe(2);
      // The person goes back to the top: the last buttons pressed are far below the window.
      const scrolled = () => page.evaluate(() => document.querySelector('.mat-drawer-content')!.scrollTop);
      await page.evaluate(() => (document.querySelector('.mat-drawer-content')!.scrollTop = 40));
      await held.get('b2')!();
      await expect(page.getByText('The booking system is busy. Ben Okafor')).toBeAttached();
      await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      expect(await scrolled()).toBe(40);
    });
  });

  test(
    'on a handset the first mark is on the first screen, and the closed actions come after the lists',
    { tag: ['@US-33', '@a11y'] },
    async ({ page, expectAccessible }) => {
      await page.setViewportSize({ width: 390, height: 844 });
      await stubRoster(page, { started: true, bookings: [ana(), booked('b2', 'Ben Okafor')], waiting: 1 });
      await page.goto(ROSTER_PATH);
      await expect(page.getByRole('radiogroup', { name: 'Attendance for Ana Ruiz' })).toBeInViewport({ ratio: 1 });
      const closed = page.getByRole('button', { name: 'Book for a customer' });
      await expect(closed).toHaveAttribute('aria-disabled', 'true');
      const waitlist = page.getByRole('heading', { name: 'Waitlist (1)' });
      expect((await closed.boundingBox())!.y).toBeGreaterThan((await waitlist.boundingBox())!.y);
      await expect(closed).toHaveAccessibleDescription(/^Closed because the class has started/);
      await expectAccessible();
    },
  );

  for (const [slug, over, said] of [
    [
      'attendance-window-closed',
      { markableUntil: '2027-01-23T15:00:00Z' },
      'The 7-day window to change attendance ended on Sat 23 Jan 2027, 10:00 AM EST.',
    ],
    [
      'attendance-window-not-open',
      { markableFrom: '2027-01-16T15:00:00Z' },
      'You can mark attendance from 10:00 AM EST',
    ],
  ] as const) {
    test(
      `a mark refused: ${slug}`,
      { tag: ['@US-33', '@AC-33.3', '@AC-33.5', '@a11y'] },
      async ({ page, expectAccessible }) => {
        await stubRoster(page, {
          started: true,
          bookings: [ana()],
          mark: (route) =>
            route.fulfill({
              status: 422,
              contentType: 'application/problem+json',
              json: { type: `x/${slug}`, title: 'x', status: 422, ...over },
            }),
        });
        await page.goto(ROSTER_PATH);
        await page.getByRole('radio', { name: 'Attended' }).press('Space');
        // The end of the window is said for the page; an early try with the person.
        const where =
          slug === 'attendance-window-closed'
            ? page.getByRole('group', { name: /Not saved/ })
            : page
                .getByRole('row', { name: /Ana Ruiz/ })
                .getByRole('status')
                .filter({ hasText: 'Not saved' });
        await expect(where).toContainText(said);
        await expectAccessible();
      },
    );
  }

  test(
    'after the window the marks can only be read, and it says when it ended',
    { tag: ['@US-33', '@AC-33.5', '@a11y'] },
    async ({ page, expectAccessible }) => {
      await stubRoster(page, { started: true, windowOpen: false, bookings: [{ ...ana(), attendance: 'ATTENDED' }] });
      await page.goto(ROSTER_PATH);
      await expect(page.getByRole('main')).toContainText('The 7-day window to change attendance ended on Sat 23 Jan');
      await expect(page.getByRole('row', { name: /Ana Ruiz/ })).toContainText('Attended');
      await expect(page.getByRole('radio')).toHaveCount(0);
      await expectAccessible();
    },
  );

  test(
    'a started class that nobody booked says so',
    { tag: ['@US-33', '@AC-33.7', '@a11y'] },
    async ({ page, expectAccessible }) => {
      await stubRoster(page, { started: true, bookings: [] });
      await page.goto(ROSTER_PATH);
      await expect(page.getByRole('main')).toContainText('Nobody was booked on this class');
      await expectAccessible();
    },
  );
});

test(
  'My bookings lists an attended class with a cancelled one under the past, newest first',
  { tag: ['@US-20', '@AC-20.2', '@a11y'] },
  async ({ page, expectAccessible }) => {
    await stubMyBookings(page, {
      past: [
        mine('p2', 'Wheel throwing', '2027-01-05T23:30:00Z', { attendance: 'ATTENDED', cancellableOnline: false }),
        cancelledByCustomer(mine('p1', 'Coil pots', '2027-01-02T15:00:00Z')),
      ],
    });
    await page.goto('/my/bookings');
    const past = page.getByRole('list', { name: 'Past and cancelled' }).getByRole('listitem');
    await expect(past).toHaveText([/Wheel throwing.*Attended/s, /Coil pots.*Cancelled by you/s]);
    await expectAccessible();
  },
);

test.describe('US-24 booking for a customer', () => {
  test.use({ expectedHttpErrors: [409, 500] });

  test(
    'searches from 3 characters, books the chosen customer and says so; focus returns to the button',
    { tag: ['@US-24', '@AC-24.1', '@AC-24.3', '@a11y'] },
    async ({ page, expectAccessible }) => {
      const stubs = await stubRoster(page, { bookings: [ana()] });
      const searches: string[] = [];
      page.on('request', (request) => request.url().includes('/staff/customers') && searches.push(request.url()));
      await page.goto(ROSTER_PATH);
      await openDialog(page);
      await expectAccessible();
      await dialog(page).getByLabel('Find a customer').fill('ca');
      await expect(dialog(page).getByRole('status').first()).toHaveText('Type at least 3 letters');
      expect(searches).toEqual([]);
      await choose(page);
      await expect(dialog(page)).toContainText('1 customer found');
      await expect(dialog(page)).toContainText('5 seats left.');
      await expectAccessible();
      await dialog(page).getByRole('button', { name: 'Book Cara Diaz' }).press('Enter');
      await expect(dialog(page)).toHaveCount(0);
      await expect(page.locator('p.saved').filter({ hasText: 'Cara Diaz is booked.' })).toBeVisible();
      await expect(page.getByRole('button', { name: 'Book for a customer' })).toBeFocused();
      await expect(page.getByRole('row', { name: /Cara Diaz/ })).toBeVisible();
      expect(stubs.sent).toEqual([`book ${CARA.id}`]);
      await expectAccessible();
      // No search term or customer in the address or the title (FR-90).
      expect(`${page.url()} ${await page.title()}`).not.toMatch(/car/i);
    },
  );

  test('while searching it says so', { tag: ['@US-24', '@a11y'] }, async ({ page, expectAccessible }) => {
    await stubRoster(page);
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    await page.route('**/api/v1/staff/customers*', async (route) => {
      await held;
      await route.fallback();
    });
    await page.goto(ROSTER_PATH);
    await openDialog(page);
    await dialog(page).getByLabel('Find a customer').fill('car');
    await expect(dialog(page)).toContainText('Searching…');
    await expectAccessible();
    release();
    await expect(dialog(page)).toContainText('1 customer found');
  });

  test(
    'no match offers no account; an already booked customer gets no button',
    { tag: ['@US-24', '@AC-24.4', '@AC-24.5', '@a11y'] },
    async ({ page, expectAccessible }) => {
      await stubRoster(page, { bookings: [{ ...ana(), customer: { ...CARA, phone: null } }] });
      await page.goto(ROSTER_PATH);
      await openDialog(page);
      await dialog(page).getByLabel('Find a customer').fill('zed');
      await expect(dialog(page)).toContainText(
        'No customer found. Check the spelling, with any accents, or search by email address. New customers need to sign up themselves.',
      );
      await expect(dialog(page).getByRole('button')).toHaveText(['Cancel']);
      await expectAccessible();
      await choose(page);
      await expect(dialog(page)).toContainText('Cara Diaz is already booked for this class');
      await expect(dialog(page).getByRole('button')).toHaveText(['Cancel']);
      await expectAccessible();
      await page.keyboard.press('Escape');
      await expect(page.getByRole('button', { name: 'Book for a customer' })).toBeFocused();
    },
  );

  test(
    'a full class: adds to the waitlist and says the place',
    { tag: ['@US-24', '@AC-24.2', '@a11y'] },
    async ({ page, expectAccessible }) => {
      const stubs = await stubRoster(page, { bookings: [ana()], capacity: 1, waiting: 2 });
      await page.goto(ROSTER_PATH);
      await openDialog(page);
      await choose(page);
      await expect(dialog(page)).toContainText('Full. Waitlist closing time: Sat 16 Jan, 8:00 AM EST.');
      await expectAccessible();
      await dialog(page).getByRole('button', { name: 'Add Cara Diaz to the waitlist' }).press('Enter');
      await expect(page.locator('p.saved').filter({ hasText: 'Cara Diaz is number 3 on the waitlist.' })).toBeVisible();
      expect(stubs.sent).toEqual([`join ${CARA.id}`]);
    },
  );

  test(
    'just filled up: asks again with the safe answer prominent, and a double click answers nothing',
    { tag: ['@US-24', '@AC-24.2', '@a11y'] },
    async ({ page, expectAccessible }) => {
      const stubs = await stubRoster(page, { bookings: [ana()], capacity: 2 });
      await page.goto(ROSTER_PATH);
      await openDialog(page);
      await choose(page);
      stubs.capacity = 1;
      await dialog(page).getByRole('button', { name: 'Book Cara Diaz' }).dblclick();
      await expect(dialog(page)).toContainText('This class has just filled up. Add Cara to the waitlist instead?');
      await expect(dialog(page).getByRole('button', { name: 'Cancel' })).toBeFocused();
      expect(stubs.sent).toEqual([]);
      await expectAccessible();
    },
  );

  test(
    'a lost answer: "we’re not sure", at 320px with large text; the next press checks before sending',
    { tag: ['@US-24', '@a11y'] },
    async ({ page, expectAccessible }) => {
      const stubs = await stubRoster(page, {
        bookings: [ana()],
        book: (route) => problem(route, 500, 'internal-error'),
      });
      await page.setViewportSize({ width: 320, height: 568 });
      await page.goto(ROSTER_PATH);
      await page.evaluate(() => (document.documentElement.style.fontSize = '200%'));
      await openDialog(page);
      await choose(page);
      const book = dialog(page).getByRole('button', { name: 'Book Cara Diaz' });
      await book.press('Enter');
      await expect(dialog(page)).toContainText('We’re not sure yet');
      await expect(dialog(page)).toContainText('Cara Diaz doesn’t show as booked.');
      await expectAccessible();
      await expectNoSidewaysScroll(page, 'booking without an answer');
      // It landed after all.
      stubs.bookings = [
        ...stubs.bookings,
        { ...booked('b9', 'Cara Diaz'), source: 'STAFF', customer: { ...CARA, phone: null } },
      ];
      await book.press('Enter');
      await expect(page.locator('p.saved').filter({ hasText: 'No answer came back at first' })).toBeAttached();
      expect(stubs.sent).toEqual([`book ${CARA.id}`]);
    },
  );
});

test.describe('what is said stays in view at 320px with large text (design N4)', () => {
  test.use({ expectedHttpErrors: [422] });
  for (const [state, over, press, said] of [
    ['just filled up', { capacity: 2 }, 'Book Cara Diaz', 'This class has just filled up.'],
    ['waitlist closed', { capacity: 1 }, 'Add Cara Diaz to the waitlist', 'The waitlist for this class has closed.'],
  ] as const) {
    test(state, { tag: ['@US-24', '@a11y'] }, async ({ page, expectAccessible }) => {
      await page.setViewportSize({ width: 320, height: 640 });
      const stubs = await stubRoster(page, {
        ...over,
        bookings: [ana()],
        join: (route) => problem(route, 422, 'waitlist-closed'),
      });
      await page.goto(ROSTER_PATH);
      await page.evaluate(() => (document.documentElement.style.fontSize = '200%'));
      await openDialog(page);
      await choose(page);
      if (state === 'just filled up') stubs.capacity = 1;
      await dialog(page).getByRole('button', { name: press }).press('Enter');
      const notice = dialog(page).getByText(said);
      const cancel = dialog(page).getByRole('button', { name: 'Cancel' });
      await expect(cancel).toBeFocused();
      await expect(cancel).toBeInViewport({ ratio: 1 });
      await expect(notice).toBeInViewport({ ratio: 1 });
      // Not behind the buttons at the foot.
      const [text, button] = [(await notice.boundingBox())!, (await cancel.boundingBox())!];
      expect(text.y + text.height).toBeLessThanOrEqual(button.y);
      await expectAccessible();
    });
  }
});

test.describe('what the search says is in view with large text (design R1)', () => {
  test.use({ expectedHttpErrors: [500] });
  const field = (page: Page) => dialog(page).getByLabel('Find a customer');
  /**
   * In the window, and not behind the buttons at the foot. Not `all`: its first line can be read (32px letters), where
   * the field and the whole text don't both fit. How the hint above it wraps differs between systems.
   */
  async function expectSeen(page: Page, what: Locator, all = true) {
    const LINE = 32;
    if (all) await expect(what).toBeInViewport({ ratio: 1 });
    else {
      await expect
        .poll(async () => {
          const { y } = (await what.boundingBox())!;
          return y >= 0 && page.viewportSize()!.height - y >= LINE;
        })
        .toBe(true);
    }
    const actions = dialog(page).locator('mat-dialog-actions');
    if ((await actions.evaluate((element) => getComputedStyle(element).position)) !== 'sticky') return;
    await expect
      .poll(async () => {
        const [text, foot] = [(await what.boundingBox())!, (await actions.boundingBox())!];
        return (all ? text.y + text.height : text.y + LINE) - foot.y;
      })
      .toBeLessThanOrEqual(1);
  }
  async function open(page: Page, height: number, over: Parameters<typeof stubRoster>[1] = {}) {
    await page.setViewportSize({ width: 320, height });
    await stubRoster(page, { bookings: [ana()], ...over });
    await page.goto(ROSTER_PATH);
    await page.evaluate(() => (document.documentElement.style.fontSize = '200%'));
    await openDialog(page);
  }

  // 640: a handset. 400 and 256: with an on-screen keyboard open.
  for (const height of [640, 400, 256]) {
    const whole = height === 640;
    test(`searching, then a failure, at 320x${height}`, { tag: ['@US-24', '@a11y'] }, async ({ page }) => {
      let release = () => {};
      const held = new Promise<void>((resolve) => (release = resolve));
      await open(page, height);
      await page.route('**/api/v1/staff/customers*', async (route) => {
        await held;
        return problem(route, 500, 'internal-error');
      });
      await field(page).pressSequentially('car');
      await expectSeen(page, dialog(page).getByText('Searching…'), height > 256);
      await expect(field(page)).toBeInViewport();
      release();
      await expectSeen(page, dialog(page).getByText('We couldn’t search. Try again.'), whole);
      // The field with the focus stays whole, border included.
      await expect(dialog(page).locator('mat-form-field')).toBeInViewport({ ratio: 1 });
      await expect(field(page)).toBeFocused();
      await expect(field(page)).toBeInViewport();
    });

    test(`nobody found, and a first result, at 320x${height}`, { tag: ['@US-24', '@a11y'] }, async ({ page }) => {
      await open(page, height);
      await field(page).pressSequentially('zed');
      // Too long for the window with large text: it starts in view, below the field.
      await expectSeen(page, dialog(page).getByText('No customer found.'), false);
      await field(page).fill('car');
      await expectSeen(page, dialog(page).getByText('1 customer found'), height > 256);
      // In 256px the field and a result don't both fit: the count says there is one.
      if (height > 256) await expectSeen(page, dialog(page).getByText('Cara Diaz'), whole);
      await expect(field(page)).toBeFocused();
      await expect(field(page)).toBeInViewport();
    });
  }

  test('already booked, at 320x640', { tag: ['@US-24', '@a11y'] }, async ({ page }) => {
    await open(page, 640, { bookings: [{ ...ana(), customer: { ...CARA, phone: null } }] });
    await field(page).fill('car');
    await dialog(page)
      .getByRole('radio', { name: /Cara Diaz/ })
      .press('Space');
    await expectSeen(page, dialog(page).getByText('Cara Diaz is already booked for this class'));
    await expect(dialog(page).getByRole('radio', { name: /Cara Diaz/ })).toBeInViewport();
  });

  test('nothing moves while typing where there is room', { tag: ['@US-24'] }, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await stubRoster(page);
    await page.goto(ROSTER_PATH);
    await openDialog(page);
    const before = await field(page).boundingBox();
    await field(page).pressSequentially('car');
    await expect(dialog(page)).toContainText('1 customer found');
    expect(await field(page).boundingBox()).toEqual(before);
  });
});

test.describe('an outcome that takes the focus is not cut off by the toolbar (design R2)', () => {
  test.use({ expectedHttpErrors: [422] });
  test(
    'a booking cancelled while marking, at 320px with large text',
    { tag: ['@US-33', '@a11y'] },
    async ({ page }) => {
      await page.setViewportSize({ width: 320, height: 640 });
      const stubs = await stubRoster(page, { started: true, bookings: [ana(), booked('b2', 'Ben Okafor')] });
      stubs.mark = (route) => {
        stubs.bookings = stubs.bookings.filter((each) => each.bookingId !== 'b1');
        return problem(route, 422, 'booking-not-confirmed');
      };
      await page.goto(ROSTER_PATH);
      await page.evaluate(() => (document.documentElement.style.fontSize = '200%'));
      // By keyboard: Safari gives a clicked radio no focus, and the box takes it only where the pressed control had it.
      await page
        .getByRole('radiogroup', { name: 'Attendance for Ana Ruiz' })
        .getByRole('radio', { name: 'Attended' })
        .press('Space');
      const box = page.getByRole('group', { name: /Not saved/ });
      await expect(box).toBeFocused();
      const toolbar = (await page.getByRole('banner').boundingBox())!;
      await expect
        .poll(async () => (await box.getByText('Not saved', { exact: true }).boundingBox())!.y)
        .toBeGreaterThanOrEqual(toolbar.y + toolbar.height);
    },
  );
});

test.describe('a class that starts while its roster is open (QA Q1, Q6)', () => {
  for (const name of ['Edit class', 'Cancel class', 'Book for a customer']) {
    test(`the focus stays on "${name}"`, { tag: ['@US-33', '@a11y'] }, async ({ page, expectAccessible }) => {
      const stubs = await stubRoster(page, { bookings: [ana()] });
      await page.goto(ROSTER_PATH);
      const control = page.getByRole(name === 'Edit class' ? 'link' : 'button', { name });
      await control.focus();
      await expect(control).toBeFocused();
      stubs.started = true;
      // As when the tab is seen again: the page asks the server.
      await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
      const closed = page.getByRole('button', { name });
      await expect(closed).toHaveAttribute('aria-disabled', 'true');
      await expect(closed).toBeFocused();
      await expectAccessible();
    });
  }

  test('forced colours mark the closed actions as disabled', { tag: ['@US-33'] }, async ({ page }) => {
    await page.emulateMedia({ forcedColors: 'active' });
    await stubRoster(page, { started: true, bookings: [ana()] });
    await page.goto(ROSTER_PATH);
    const grey = await page.evaluate(() => {
      const probe = document.body.appendChild(document.createElement('span'));
      probe.style.color = 'GrayText';
      const colour = getComputedStyle(probe).color;
      probe.remove();
      return colour;
    });
    for (const name of ['Edit class', 'Cancel class', 'Book for a customer']) {
      const button = page.getByRole('button', { name });
      await expect(button).toHaveCSS('color', grey);
      await expect(button).toHaveCSS('border-top-color', grey);
    }
  });
});

test.describe('states a real server can’t be brought into', () => {
  test.use({ expectedHttpErrors: [409, 422, 500, 503] });

  test(
    'a busy server and a former customer: said with the person, and nothing to reach them by',
    { tag: ['@US-33', '@AC-37.2', '@a11y'] },
    async ({ page, expectAccessible }) => {
      await stubRoster(page, {
        started: true,
        bookings: [ana(), { ...booked('b2', 'Ben Okafor'), customer: null as never }],
        mark: (route) => problem(route, 503, 'busy'),
      });
      await page.goto(ROSTER_PATH);
      const former = page.getByRole('row', { name: /Former customer/ });
      await expect(former.getByRole('link')).toHaveCount(0);
      await former.getByText('Attended').click();
      await expect(former).toContainText('The booking system is busy. Former customer is still marked Not marked.');
      await expectAccessible();
      await expectNoSidewaysScroll(page, 'a busy mark');
    },
  );

  test(
    'a search that fails, and one that is too short, which is said once',
    { tag: ['@US-24', '@a11y'] },
    async ({ page, expectAccessible }) => {
      await stubRoster(page);
      await page.route('**/api/v1/staff/customers*', (route) => problem(route, 500, 'internal-error'));
      await page.goto(ROSTER_PATH);
      await openDialog(page);
      await dialog(page).getByLabel('Find a customer').fill('ca');
      await expect(dialog(page).getByRole('status').first()).toHaveText('Type at least 3 letters');
      // Heard, not shown a second time under the field's own hint.
      expect((await dialog(page).getByRole('status').first().boundingBox())!.width).toBeLessThanOrEqual(1);
      await expectAccessible();
      await dialog(page).getByLabel('Find a customer').fill('car');
      await expect(dialog(page)).toContainText('We couldn’t search. Try again.');
      await expectAccessible();
    },
  );

  test(
    'sending, then a class that can no longer be booked',
    { tag: ['@US-24', '@a11y'] },
    async ({ page, expectAccessible }) => {
      const stubs = await stubRoster(page, { bookings: [ana()] });
      let release = () => {};
      const held = new Promise<void>((resolve) => (release = resolve));
      stubs.book = async (route) => {
        await held;
        return problem(route, 422, 'class-cancelled');
      };
      await page.goto(ROSTER_PATH);
      await openDialog(page);
      await choose(page);
      await dialog(page).getByRole('button', { name: 'Book Cara Diaz' }).press('Enter');
      await expect(dialog(page).getByRole('button', { name: 'Booking…' })).toBeVisible();
      await expect(dialog(page).getByRole('progressbar', { name: 'Booking' })).toBeVisible();
      // The bar never stops moving, and the scan waits for animations to end.
      await page.evaluate(() => document.getAnimations().forEach((animation) => animation.cancel()));
      await expectAccessible();
      release();
      await expect(dialog(page)).toContainText('Pinch pots has been cancelled, so nobody can be booked');
      await expect(dialog(page).getByRole('button')).toHaveText(['Close']);
      await expectAccessible();
    },
  );

  test('a waitlist that has closed', { tag: ['@US-24', '@a11y'] }, async ({ page, expectAccessible }) => {
    await stubRoster(page, {
      bookings: [ana()],
      capacity: 1,
      join: (route) => problem(route, 422, 'waitlist-closed'),
    });
    await page.goto(ROSTER_PATH);
    await openDialog(page);
    await choose(page);
    await dialog(page).getByRole('button', { name: 'Add Cara Diaz to the waitlist' }).press('Enter');
    await expect(dialog(page)).toContainText('The waitlist for this class has closed.');
    await expectAccessible();
  });
});

// Change proposal 2, D2.
test.describe('the teacher filter of the class list', () => {
  const TEACHER = '22222222-2222-4222-8222-222222222222';

  async function stubList(page: Page): Promise<string[]> {
    const asked: string[] = [];
    await stubRoster(page);
    await page.route('**/api/v1/staff/teachers', (route) =>
      route.fulfill({ json: { content: [{ id: TEACHER, name: MIRA.name, role: 'TEACHER' }] } }),
    );
    await page.route(/\/api\/v1\/staff\/classes(\?|$)/, (route) => {
      const teacher = new URL(route.request().url()).searchParams.get('teacherId');
      asked.push(teacher ?? '');
      return route.fulfill({ json: listPage(teacher ? [] : [listItem({ priceUsd: '45.00' })]) });
    });
    return asked;
  }

  test(
    'narrows the list, keeps the teacher in the address and offers all again',
    { tag: ['@a11y'] },
    async ({ page, expectAccessible }) => {
      const asked = await stubList(page);
      await page.goto('/office/classes');
      await expect(page.getByRole('row', { name: /Wheel throwing basics/ })).toContainText('2 h · $45');
      const select = page.getByLabel('Teacher', { exact: true });
      await select.focus();
      await select.selectOption({ label: 'Mira Chen' });
      await expect(page).toHaveURL(new RegExp(`teacher=${TEACHER}$`));
      await expect(page.getByRole('heading', { name: 'Mira Chen has no upcoming classes.' })).toBeVisible();
      await expect(select).toBeFocused();
      expect(asked).toContain(TEACHER);
      await expectAccessible();
      await expectNoSidewaysScroll(page, 'a teacher without classes');
      await page.getByRole('button', { name: 'Show all teachers' }).press('Enter');
      await expect(page.getByRole('row', { name: /Wheel throwing basics/ })).toBeVisible();
      await expect(select).toBeFocused();
    },
  );
});
