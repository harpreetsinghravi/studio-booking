import type { Page } from '@playwright/test';
import { BEN, CLASS_PATH, NOW, fullClass, myBooking, place, problem, stubClassPage } from '../../support/booking-stubs';
import { expectInWindow, expectNoSidewaysScroll } from '../../support/layout';
import { mine, stubMyBookings, waiting } from '../../support/my-bookings-stubs';
import { expect, test } from '../../fixtures';

// US-19, US-26 to US-28: the waitlist in the states a browser can't make a real server produce. The API is stubbed to
// the contract; the cut-off and the order of the line are the server's and are tested there.

const card = (page: Page) => page.getByRole('complementary');
const join = (page: Page) => card(page).getByRole('button', { name: 'Join the waitlist' });
const leave = (page: Page) => card(page).getByRole('button', { name: 'Leave the waitlist' });
const dialog = (page: Page) => page.getByRole('dialog');
const enlarge = (page: Page) => page.evaluate(() => (document.documentElement.style.fontSize = '200%'));

test.beforeEach(({ page }) => page.clock.setFixedTime(NOW));

test.describe('US-26 join the waitlist', () => {
  test.use({ expectedHttpErrors: [400, 409, 422, 500] });

  test(
    'a double click joins once; the number is said once and is on screen at 320 px with 200% text',
    { tag: ['@US-26', '@AC-26.1', '@a11y', '@smoke'] },
    async ({ page, expectAccessible }) => {
      const stubs = await stubClassPage(page, { details: fullClass() });
      await page.setViewportSize({ width: 320, height: 568 });
      await page.goto(CLASS_PATH);
      await enlarge(page);
      await expect(card(page)).toContainText('If a seat comes free, we book it for you. We don’t ask first');
      await expect(card(page)).toContainText('The waitlist closes Sat 16 Jan, 8:00 AM EST.');
      await expectAccessible();
      await expectNoSidewaysScroll(page, 'a full class');
      await join(page).dblclick();
      await expect(card(page).getByRole('status')).toContainText('You’re number 1 on the waitlist');
      await expect(dialog(page)).toHaveCount(0);
      await expect(card(page)).toBeFocused();
      await expectInWindow(page, card(page).getByRole('heading', { name: 'You’re number 1 on the waitlist' }));
      await expect(leave(page)).toBeVisible();
      await expect(card(page)).toContainText('If a seat comes free, we book it for you and email you.');
      await expectAccessible();
      await expectNoSidewaysScroll(page, 'joined');
      expect(stubs.joins).toEqual([{ classId: 'c1' }]);
    },
  );

  for (const refusal of [
    {
      slug: 'seats-available',
      status: 409,
      ac: '@AC-26.3',
      role: 'status',
      said: 'You weren’t added to the waitlist. Book the seat now if you want it.',
    },
    {
      slug: 'waitlist-closed',
      status: 422,
      ac: '@AC-26.5',
      role: 'alert',
      said: 'The waitlist for this class has closed.',
    },
  ]) {
    test(`refused: ${refusal.slug}`, { tag: ['@US-26', refusal.ac, '@a11y'] }, async ({ page, expectAccessible }) => {
      const stubs = await stubClassPage(page, { details: fullClass() });
      stubs.join = (route) => {
        stubs.details =
          refusal.slug === 'seats-available'
            ? fullClass({ seatsLeft: 1, availability: 'AVAILABLE', waitlistOpen: false })
            : fullClass({ waitlistOpen: false });
        return problem(route, refusal.status, refusal.slug);
      };
      await page.goto(CLASS_PATH);
      await join(page).press('Enter');
      await expect(card(page).getByRole(refusal.role as 'status' | 'alert')).toContainText(refusal.said);
      await expect(join(page)).toHaveCount(0);
      if (refusal.slug === 'seats-available') {
        await expect(card(page).getByRole('button', { name: 'Book a seat' })).toBeVisible();
      }
      await expectAccessible();
    });
  }

  test(
    'a lost answer is read back, and nothing is sent twice',
    { tag: ['@US-26', '@AC-26.6', '@a11y'] },
    async ({ page, expectAccessible }) => {
      const stubs = await stubClassPage(page, { details: fullClass() });
      stubs.join = (route) => {
        stubs.entry = place(1);
        return route.fulfill({ status: 500, contentType: 'application/problem+json', body: '{}' });
      };
      await page.goto(CLASS_PATH);
      await join(page).press('Enter');
      await expect(card(page).getByRole('status')).toContainText('You’re number 1 on the waitlist');
      await expect(card(page).getByRole('status')).toContainText(
        'That took longer than usual, but you’re on the list.',
      );
      expect(stubs.joins).toHaveLength(1);
      await expectAccessible();
    },
  );

  test(
    'a failure keeps the button and the focus; the next press sends once more',
    { tag: ['@US-26'] },
    async ({ page }) => {
      const stubs = await stubClassPage(page, { details: fullClass() });
      const joined = stubs.join;
      stubs.join = (route) => {
        stubs.join = joined;
        return problem(route, 400, 'bad-request');
      };
      await page.goto(CLASS_PATH);
      await join(page).press('Enter');
      await expect(card(page).getByRole('alert')).toContainText('Something went wrong, so you weren’t added.');
      const again = card(page).getByRole('button', { name: 'Try again' });
      await expect(again).toBeFocused();
      await again.press('Enter');
      await expect(card(page).getByRole('status')).toContainText('You’re number 1 on the waitlist');
      expect(stubs.joins).toHaveLength(2);
    },
  );

  test(
    'somebody else has signed in meanwhile: nothing is sent, and it is said once',
    { tag: ['@US-26', '@AC-26.8'] },
    async ({ page }) => {
      const stubs = await stubClassPage(page, { details: fullClass() });
      await page.goto(CLASS_PATH);
      await expect(join(page)).toBeVisible();
      stubs.user = BEN;
      await join(page).press('Enter');
      await expect(card(page).getByRole('alert')).toContainText('You’re now signed in as Ben Cole.');
      await expect(card(page).getByRole('heading', { name: 'A different account is signed in' })).toHaveCount(1);
      expect(stubs.joins).toEqual([]);
    },
  );
});

test.describe('US-19 after "just filled up"', () => {
  test.use({ expectedHttpErrors: [409] });

  for (const open of [true, false]) {
    test(
      open ? 'the waitlist is offered while it is open' : 'no waitlist is offered once it has closed',
      { tag: ['@US-19', open ? '@AC-19.2' : '@AC-19.3', '@a11y'] },
      async ({ page, expectAccessible }) => {
        const stubs = await stubClassPage(page);
        stubs.book = (route) => {
          stubs.details = fullClass({ waitlistOpen: open });
          return route.fulfill({
            status: 409,
            contentType: 'application/problem+json',
            json: { type: 'x/class-full', title: 'x', status: 409, waitlistOpen: open },
          });
        };
        await page.goto(CLASS_PATH);
        await card(page).getByRole('button', { name: 'Book a seat' }).press('Enter');
        await expect(card(page).getByRole('alert')).toContainText('This class has just filled up.');
        await expect(join(page)).toHaveCount(open ? 1 : 0);
        await expectAccessible();
        if (open) {
          await join(page).press('Enter');
          await expect(card(page).getByRole('status')).toContainText('You’re number 1 on the waitlist');
          await expect(card(page)).not.toContainText('just filled up');
        }
      },
    );
  }
});

test.describe('US-27 leave the waitlist', () => {
  test(
    'asks first with the safe answer filled; a double click can’t answer it; then says it was left',
    { tag: ['@US-27', '@AC-27.1', '@a11y', '@smoke'] },
    async ({ page, expectAccessible }) => {
      const stubs = await stubClassPage(page, { details: fullClass(), entry: place(2) });
      await page.setViewportSize({ width: 320, height: 568 });
      await page.goto(CLASS_PATH);
      await enlarge(page);
      await expect(card(page)).toContainText('You’re number 2 on the waitlist');
      await expect(card(page)).toContainText('Can’t come any more? Leave the waitlist.');
      // D6: at large text the chip's one line runs long: its icon keeps its shape.
      await page.evaluate(() => (document.documentElement.style.fontSize = '200%'));
      const icon = card(page).locator('app-status-chip mat-icon');
      expect((await icon.boundingBox())!.width).toBe(16);
      await page.evaluate(() => (document.documentElement.style.fontSize = ''));
      await expectNoSidewaysScroll(page, 'waiting');
      await expectAccessible();
      await leave(page).dblclick();
      await expect(dialog(page)).toBeVisible();
      await expect(dialog(page)).toContainText('You’re number 2.');
      await expectAccessible();
      await dialog(page).getByRole('button', { name: 'Keep my place' }).press('Enter');
      await expect(leave(page)).toBeFocused();
      expect(stubs.leaves).toEqual([]);
      await leave(page).press('Enter');
      await dialog(page).getByRole('button', { name: 'Leave waitlist' }).press('Enter');
      await expect(card(page).getByRole('status')).toContainText('You left the waitlist for Pinch pots.');
      await expect(card(page)).toBeFocused();
      await expectInWindow(page, card(page).getByRole('heading', { name: 'You left the waitlist' }));
      await expect(join(page)).toBeVisible();
      await expectAccessible();
      await expectNoSidewaysScroll(page, 'left');
    },
  );
});

test.describe('US-20 and US-28 in My bookings', () => {
  const PLACE = waiting('e1', 'Hand building', '2027-01-23T15:00:00Z');
  const PROMOTED = mine('b1', 'Wheel throwing basics', '2027-01-12T23:30:00Z', { source: 'PROMOTION' });
  const BOOKED = mine('b2', 'Pinch pots', '2027-01-16T15:00:00Z');

  test(
    'places with their number, seats from the waitlist, and leaving moves the row to the past',
    { tag: ['@US-20', '@US-27', '@US-28', '@AC-20.1', '@AC-27.1', '@a11y', '@smoke'] },
    async ({ page, expectAccessible }) => {
      const stubs = await stubMyBookings(page, { upcoming: [PROMOTED, BOOKED], places: [PLACE] });
      await page.goto('/my/bookings');
      const main = page.getByRole('main');
      await expect(main.getByRole('heading', { level: 3 })).toHaveText([
        'Wheel throwing basics',
        'Pinch pots',
        'Hand building',
      ]);
      const row = (title: string) => main.getByRole('listitem').filter({ hasText: title });
      await expect(row('Wheel throwing basics')).toContainText('You have a seat from the waitlist.');
      await expect(row('Wheel throwing basics')).toContainText('Cancel online until Mon 11 Jan 2027, 6:30 PM EST');
      await expect(row('Hand building')).toContainText('Waitlist position 2');
      await expect(row('Hand building')).toContainText('we book it for you and email you.');
      await expect(row('Hand building')).toContainText('The waitlist closes Sat 23 Jan, 8:00 AM EST.');
      await expectAccessible();
      await expectNoSidewaysScroll(page, 'places');
      await page.getByRole('button', { name: 'Leave waitlist: Hand building, Sat 23 Jan' }).press('Enter');
      await dialog(page).getByRole('button', { name: 'Leave waitlist' }).press('Enter');
      const outcome = page.getByRole('group', { name: /You left the waitlist/ });
      await expect(outcome).toBeFocused();
      await expect(outcome.getByRole('link', { name: 'See Hand building' })).toBeVisible();
      await expect(row('Hand building').last()).toContainText('Left the waitlist');
      expect(stubs.left).toEqual(['e1']);
      await expectAccessible();
    },
  );

  // ADR-003: nothing depends on this device's clock. Wrong by hours either way, the page says the same facts.
  for (const [clock, now] of [
    ['slow', '2027-01-23T08:00:00Z'],
    ['fast', '2027-01-23T19:00:00Z'],
  ]) {
    test(
      `a waiting place keeps its way out on a device whose clock is hours ${clock}`,
      { tag: ['@US-20', '@US-27', '@a11y'] },
      async ({ page, expectAccessible }) => {
        await page.clock.setFixedTime(new Date(now));
        await stubMyBookings(page, { places: [PLACE] });
        await page.goto('/my/bookings');
        const main = page.getByRole('main');
        await expect(main).toContainText('Waitlist position 2');
        await expect(main).toContainText(
          'The waitlist closes Sat 23 Jan, 8:00 AM EST. After that, anyone can book a free seat on the class page.',
        );
        await expect(page.getByRole('button', { name: 'Leave waitlist: Hand building, Sat 23 Jan' })).toBeVisible();
        await expectAccessible();
        await expectNoSidewaysScroll(page, 'waiting place');
      },
    );
  }

  test(
    'the number has changed: nothing is sent, and the new one is said',
    { tag: ['@US-27', '@a11y'] },
    async ({ page, expectAccessible }) => {
      const stubs = await stubMyBookings(page, { places: [PLACE] });
      await page.goto('/my/bookings');
      await page.getByRole('button', { name: /^Leave waitlist/ }).press('Enter');
      stubs.places = [{ ...PLACE, position: 1 }];
      await dialog(page).getByRole('button', { name: 'Leave waitlist' }).press('Enter');
      await expect(page.getByRole('group', { name: /You’ve moved up/ })).toContainText(
        'You’re now number 1 for Hand building on Sat 23 Jan, and still on the waitlist.',
      );
      expect(stubs.left).toEqual([]);
      await expectAccessible();
    },
  );
});

test.describe('the class page by the server’s word (ADR-003)', () => {
  for (const [clock, now] of [
    ['slow', '2027-01-16T08:00:00Z'],
    ['fast', '2027-01-16T19:00:00Z'],
  ]) {
    test(
      `a clock hours ${clock} neither closes an open place nor hides a free seat`,
      { tag: ['@US-27', '@a11y'] },
      async ({ page, expectAccessible }) => {
        await page.clock.setFixedTime(new Date(now));
        const stubs = await stubClassPage(page, { details: fullClass(), entry: place(1) });
        await page.goto(CLASS_PATH);
        await expect(card(page)).toContainText('You’re number 1 on the waitlist');
        await expect(leave(page)).toBeVisible();
        // Less than two hours before the class: too late to cancel online as well.
        stubs.details = fullClass({
          seatsLeft: 1,
          availability: 'AVAILABLE',
          waitlistOpen: false,
          cancellableOnlineIfBookedNow: false,
        });
        await page.reload();
        await expect(card(page)).toContainText('The waitlist has closed and you didn’t get a seat from it.');
        await expect(card(page)).toContainText('One is free now, and anyone can book it.');
        await expect(card(page)).toContainText('Can’t be cancelled online');
        await expect(card(page).getByRole('button', { name: 'Book anyway' })).toBeVisible();
        await expect(leave(page)).toHaveCount(0);
        await expectAccessible();
        await expectNoSidewaysScroll(page, 'closed, a seat free');
      },
    );
  }

  test('closed while the class is still full', { tag: ['@US-26', '@a11y'] }, async ({ page, expectAccessible }) => {
    await stubClassPage(page, { details: fullClass({ waitlistOpen: false }), entry: place(1) });
    await page.goto(CLASS_PATH);
    await expect(card(page)).toContainText('If a seat comes free, you can still book it here.');
    await expect(join(page)).toHaveCount(0);
    await expect(leave(page)).toHaveCount(0);
    await expectAccessible();
  });
});

test.describe('US-27 leaving a place that is already over (R7)', () => {
  test(
    'a seat had just been booked for the person: it is said, with cancelling',
    { tag: ['@US-27', '@US-28', '@a11y'] },
    async ({ page, expectAccessible }) => {
      const stubs = await stubClassPage(page, { details: fullClass(), entry: place(1) });
      await page.goto(CLASS_PATH);
      await leave(page).press('Enter');
      stubs.entry = place(null, { status: 'PROMOTED' });
      stubs.booking = { ...myBooking, source: 'PROMOTION' };
      await page.route('**/api/v1/me/class-states/c1', (route) =>
        route.fulfill({ json: { classId: 'c1', booking: stubs.booking, waitlistEntry: null } }),
      );
      await dialog(page).getByRole('button', { name: 'Leave waitlist' }).press('Enter');
      await expect(card(page).getByRole('alert')).toContainText(
        'A seat came free before you left the waitlist, so you’re booked for Pinch pots',
      );
      await expect(card(page).getByRole('button', { name: 'Cancel booking' })).toBeVisible();
      await expect(card(page)).not.toContainText('Number 1');
      await expect(join(page)).toHaveCount(0);
      expect(stubs.leaves).toEqual([]);
      await expectAccessible();
    },
  );
});

test(
  'a seat from the waitlist is said on the class page, with its own last moment to cancel',
  {
    tag: ['@US-28', '@AC-28.3', '@a11y'],
  },
  async ({ page, expectAccessible }) => {
    await stubClassPage(page, {
      details: fullClass(),
      booking: { ...myBooking, source: 'PROMOTION', cancelBy: '2027-01-16T13:00:00Z' },
    });
    await page.goto(CLASS_PATH);
    await expect(card(page)).toContainText('You have a seat from the waitlist.');
    await expect(card(page)).toContainText('Cancel online until Sat 16 Jan 2027, 8:00 AM EST.');
    await expectAccessible();
  },
);

// The states between: each said on the card or the row, and checked for accessibility.
test.describe('US-26 and US-27 in between', () => {
  test.use({ expectedHttpErrors: [409, 500] });

  test(
    'already waiting: the number, what happens with a free seat and the way out',
    { tag: ['@US-26', '@AC-26.6', '@a11y'] },
    async ({ page, expectAccessible }) => {
      const stubs = await stubClassPage(page, { details: fullClass() });
      stubs.join = (route) => {
        stubs.entry = place(3);
        return problem(route, 409, 'already-waiting');
      };
      await page.goto(CLASS_PATH);
      await join(page).press('Enter');
      const said = card(page).getByRole('status');
      await expect(said).toContainText('You’re number 3 on the waitlist.');
      await expect(said).toContainText('If a seat comes free, we book it for you and email you.');
      await expect(leave(page)).toBeVisible();
      await expectAccessible();
      await expectNoSidewaysScroll(page, 'already waiting');
    },
  );

  // No axe scan here: the progress bar never stops moving, and the scan waits for animations to end.
  test('joining under way keeps the focus on the button that says so', { tag: ['@US-26'] }, async ({ page }) => {
    const stubs = await stubClassPage(page, { details: fullClass() });
    stubs.join = () => new Promise(() => {});
    await page.goto(CLASS_PATH);
    await join(page).press('Enter');
    await expect(card(page).getByRole('button', { name: 'Joining…' })).toBeFocused();
    await expect(card(page).getByRole('progressbar', { name: 'Joining the waitlist' })).toBeVisible();
  });

  test(
    'leaving with a lost answer that can’t be checked claims neither',
    { tag: ['@US-27', '@a11y'] },
    async ({ page, expectAccessible }) => {
      const stubs = await stubClassPage(page, { details: fullClass(), entry: place(2) });
      stubs.leave = async (route) => {
        await page.route('**/api/v1/me/waitlist-entries/e1', (each) => problem(each, 500, 'internal-error'));
        return problem(route, 500, 'internal-error');
      };
      await page.goto(CLASS_PATH);
      await leave(page).press('Enter');
      await dialog(page).getByRole('button', { name: 'Leave waitlist' }).press('Enter');
      await expect(card(page).getByRole('alert')).toContainText('We couldn’t confirm whether you left the waitlist');
      await expect(card(page)).toContainText('Not checked');
      await expectAccessible();
    },
  );

  test(
    'leaving with a lost answer in My bookings: not sure, with the number that still shows',
    { tag: ['@US-27', '@a11y'] },
    async ({ page, expectAccessible }) => {
      await stubMyBookings(page, { places: [waiting('e1', 'Hand building', '2027-01-23T15:00:00Z')] });
      await page.route('**/api/v1/me/waitlist-entries/e1/leave', (route) => problem(route, 500, 'internal-error'));
      await page.goto('/my/bookings');
      await page.getByRole('button', { name: /^Leave waitlist/ }).press('Enter');
      await dialog(page).getByRole('button', { name: 'Leave waitlist' }).press('Enter');
      const outcome = page.getByRole('group', { name: /We’re not sure yet/ });
      await expect(outcome).toContainText('You still show as number 2 on the waitlist for Hand building');
      await expectAccessible();
      await expectNoSidewaysScroll(page, 'leave failed');
    },
  );
});
