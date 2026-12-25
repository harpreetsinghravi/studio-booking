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
      await expect(card(page)).toContainText('Full. The waitlist closes Sat 16 Jan 2027, 8:00 AM EST.');
      await expectAccessible();
      await expectNoSidewaysScroll(page, 'a full class');
      await join(page).dblclick();
      await expect(card(page).getByRole('status')).toContainText('You’re number 1 on the waitlist');
      await expect(dialog(page)).toHaveCount(0);
      await expect(card(page)).toBeFocused();
      await expectInWindow(page, card(page).getByRole('heading', { name: 'You’re number 1 on the waitlist' }));
      await expect(leave(page)).toBeVisible();
      await expectAccessible();
      await expectNoSidewaysScroll(page, 'joined');
      expect(stubs.joins).toEqual([{ classId: 'c1' }]);
    },
  );

  for (const refusal of [
    { slug: 'seats-available', status: 409, ac: '@AC-26.3', said: 'A seat is free now. Book it instead.' },
    { slug: 'waitlist-closed', status: 422, ac: '@AC-26.5', said: 'The waitlist for this class has closed.' },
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
      await expect(card(page).getByRole('alert')).toContainText(refusal.said);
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
      await expect(card(page).getByRole('status')).toContainText('so we checked');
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
      await expect(card(page)).toContainText('You’re number 2 on the waitlist.');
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

  test(
    'after the cut-off a place reads as closed, with nothing to press',
    { tag: ['@US-20', '@a11y'] },
    async ({ page, expectAccessible }) => {
      await page.clock.setFixedTime(new Date('2027-01-23T13:00:00Z'));
      await stubMyBookings(page, { places: [PLACE] });
      await page.goto('/my/bookings');
      await expect(page.getByRole('main')).toContainText('Waitlist closed, no seat');
      await expect(page.getByRole('button', { name: /Leave/ })).toHaveCount(0);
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
