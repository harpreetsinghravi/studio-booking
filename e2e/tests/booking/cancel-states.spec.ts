import type { Page } from '@playwright/test';
import {
  ANA,
  BEN,
  CLASS_PATH,
  NOW,
  classDetails,
  myBooking,
  problem,
  stubClassPage,
} from '../../support/booking-stubs';
import { expectInWindow, expectNoSidewaysScroll } from '../../support/layout';
import { signOutFromHeader } from '../../support/sign-out';
import { cancelledByCustomer, mine, stubMyBookings } from '../../support/my-bookings-stubs';
import { expect, test } from '../../fixtures';

// US-20 and US-21: My bookings and cancelling, in the states a browser can't make a real server produce. The API is
// stubbed to the contract; the 24-hour line itself is the server's and is tested there.

const PINCH = mine('b1', 'Pinch pots', '2027-01-16T15:00:00Z');
// AC-20.5: the class is after the clocks change, its cancel-by time before.
const GLAZING = mine('b2', 'Glazing workshop', '2027-03-14T14:00:00Z');
const LATE = mine('b3', 'Wheel throwing basics', '2027-01-05T15:00:00Z', { cancellableOnline: false });

const row = (page: Page, title: string) => page.getByRole('listitem').filter({ hasText: title });
const outcome = (page: Page) => page.getByRole('group', { name: /cancel|sure|changed|account|booking/i }).first();
const cancelButton = (page: Page, title: string) =>
  page.getByRole('button', { name: new RegExp(`^Cancel booking: ${title}`) });
const dialog = (page: Page) => page.getByRole('dialog');

async function cancel(page: Page, title: string): Promise<void> {
  await cancelButton(page, title).press('Enter');
  await dialog(page).getByRole('button', { name: 'Cancel booking' }).press('Enter');
}

test.beforeEach(({ page }) => page.clock.setFixedTime(NOW));

test.describe('US-20 My bookings', () => {
  test(
    'lists what is coming with its last moment to cancel, and what is past; both survive a reload',
    { tag: ['@US-20', '@AC-20.5', '@a11y'] },
    async ({ page, expectAccessible }) => {
      await stubMyBookings(page, {
        upcoming: [LATE, GLAZING],
        past: [cancelledByCustomer(mine('p1', 'Coil pots', '2027-01-02T15:00:00Z'))],
      });
      await page.goto('/my/bookings');
      await expect(row(page, 'Glazing workshop')).toContainText('Cancel online until Sat 13 Mar 2027, 9:00 AM EST');
      await expect(row(page, 'Wheel throwing basics')).toContainText(
        'Too late to cancel online. To cancel, call the studio on (212) 555-0147.',
      );
      await expect(row(page, 'Wheel throwing basics').getByRole('button')).toHaveCount(0);
      await expect(row(page, 'Coil pots')).toContainText('Cancelled by you');
      await expect(page.getByRole('heading', { level: 2 })).toHaveText(['Coming up', 'Past and cancelled']);
      await expectAccessible();
      await expectNoSidewaysScroll(page, 'My bookings');
      await page.reload();
      await expect(row(page, 'Glazing workshop')).toBeVisible();
    },
  );

  test(
    'says there are none, with the way to the schedule',
    { tag: ['@US-20', '@AC-20.3', '@a11y'] },
    async ({ page, expectAccessible }) => {
      await stubMyBookings(page);
      await page.goto('/my/bookings');
      await expect(page.getByRole('heading', { name: 'You have no bookings yet.' })).toBeVisible();
      await expectAccessible();
      await expectNoSidewaysScroll(page, 'no bookings');
      await page.getByRole('main').getByRole('link', { name: 'See the schedule' }).click();
      await expect(page).toHaveURL(/\/$/);
    },
  );

  test(
    'while it loads the page says so and is accessible',
    { tag: ['@US-20', '@a11y'] },
    async ({ page, expectAccessible }) => {
      await stubMyBookings(page);
      await page.route('**/api/v1/me/**', () => new Promise(() => {})); // never answered
      await page.goto('/my/bookings');
      await expect(page.getByRole('status').filter({ hasText: 'Loading your bookings…' })).toBeAttached();
      await expectAccessible();
    },
  );

  test(
    'signing out here leads to sign-in and nowhere else, however slow the next token is',
    { tag: ['@smoke', '@US-02'] },
    async ({ page }) => {
      const stubs = await stubMyBookings(page);
      let release = () => {};
      const held = new Promise<void>((resolve) => (release = resolve));
      let over = false;
      let asked = false;
      await page.route('**/api/v1/auth/logout', (route) => {
        over = true;
        stubs.user = null;
        return route.fulfill({ status: 204, body: '' });
      });
      await page.route('**/api/v1/auth/csrf', async (route) => {
        if (over) {
          asked = true;
          await held;
        }
        return route.fallback();
      });
      const visited: string[] = [];
      page.on('framenavigated', (frame) => visited.push(new URL(frame.url()).pathname));
      await page.goto('/my/bookings');
      await expect(page.getByRole('heading', { level: 1, name: 'My bookings' })).toBeVisible();
      await signOutFromHeader(page, stubs.user!.name);
      // The session is over and the token still on its way: the page has had every chance to leave by itself.
      await expect.poll(() => asked).toBe(true);
      await expect(page.getByRole('banner')).not.toContainText(ANA.name);
      release();
      await expect(page).toHaveURL(/\/sign-in$/);
      expect(visited).not.toContain('/signed-out');
    },
  );

  for (const order of ['before', 'after'] as const) {
    test(
      `signing out while the list loads goes to sign-in only, its 401 arriving ${order} the sign-out’s answer`,
      { tag: ['@smoke', '@US-02'] },
      async ({ page }) => {
        const stubs = await stubMyBookings(page);
        const gate = () => {
          let open = () => {};
          const held = new Promise<void>((resolve) => (open = resolve));
          return { held, open };
        };
        const list = gate();
        const logout = gate();
        const token = gate();
        const asked = { logout: false, token: false };
        let refused = 0;
        let over = false;
        await page.route('**/api/v1/me/booking-items**', async (route) => {
          await list.held;
          await problem(route, 401, 'session-ended');
          refused += 1;
        });
        await page.route('**/api/v1/auth/logout', async (route) => {
          asked.logout = true;
          over = true;
          stubs.user = null;
          await logout.held;
          await route.fulfill({ status: 204, body: '' });
        });
        await page.route('**/api/v1/auth/csrf', async (route) => {
          if (over) {
            asked.token = true;
            await token.held;
          }
          return route.fallback();
        });
        const visited: string[] = [];
        page.on('framenavigated', (frame) => {
          const address = new URL(frame.url());
          visited.push(address.pathname + address.search);
        });
        await page.goto('/my/bookings');
        await expect(page.getByRole('heading', { level: 1, name: 'My bookings' })).toBeVisible();
        await signOutFromHeader(page, ANA.name);
        await expect.poll(() => asked.logout).toBe(true);
        if (order === 'after') {
          logout.open();
          await expect.poll(() => asked.token).toBe(true);
        }
        list.open();
        await expect.poll(() => refused).toBeGreaterThan(0);
        if (order === 'before') {
          // Long enough for the page to have left by itself, had it been going to.
          await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 0)));
          logout.open();
          await expect.poll(() => asked.token).toBe(true);
        }
        token.open();
        await expect(page.getByRole('main')).toContainText('You’ve been signed out.');
        expect(visited.filter((path) => path.startsWith('/signed-out') || path.includes('return='))).toEqual([]);
      },
    );
  }

  test('shows older bookings page by page', { tag: ['@US-20'] }, async ({ page }) => {
    const past = Array.from({ length: 23 }, (_, i) =>
      mine(`p${i}`, `Old class ${i + 1}`, new Date(Date.parse('2027-01-02T15:00:00Z') - i * 86_400_000).toISOString()),
    );
    await stubMyBookings(page, { past });
    await page.goto('/my/bookings');
    await page.getByRole('button', { name: 'Show older' }).press('Enter');
    await expect(page.getByRole('heading', { level: 3, name: 'Old class 21', exact: true })).toBeFocused();
    await expect(page.getByRole('heading', { level: 3 })).toHaveCount(23);
    await expect(page.getByRole('button', { name: 'Show older' })).toHaveCount(0);
  });
});

test.describe('US-21 cancel a booking', () => {
  test.use({ expectedHttpErrors: [404, 422, 500] });

  test(
    'asks first with the safe answer focused; cancelling says so once and the row moves to past',
    { tag: ['@US-21', '@AC-21.1', '@AC-21.2', '@a11y'] },
    async ({ page, expectAccessible }) => {
      const stubs = await stubMyBookings(page, { upcoming: [PINCH] });
      await page.goto('/my/bookings');
      await cancelButton(page, 'Pinch pots').press('Enter');
      await expect(dialog(page)).toHaveAccessibleName('Cancel your booking for Pinch pots on Sat 16 Jan?');
      await expect(dialog(page).getByRole('button', { name: 'Keep my seat' })).toBeFocused();
      await expectAccessible();
      await page.keyboard.press('Enter');
      await expect(cancelButton(page, 'Pinch pots')).toBeFocused();
      expect(stubs.sent).toEqual([]);

      await cancel(page, 'Pinch pots');
      await expect(outcome(page)).toBeFocused();
      await expect(outcome(page)).toHaveAccessibleName(
        /Booking cancelled .*Changed your mind\?\s*See Pinch pots\s*to book again while seats are left\./,
      );
      await expect(row(page, 'Pinch pots')).toContainText('Cancelled by you');
      await expect(page.getByRole('main')).toContainText('Nothing booked.');
      expect(stubs.sent).toEqual(['b1']);
      await expectAccessible();
      await expectNoSidewaysScroll(page, 'booking cancelled');
    },
  );

  test(
    'the question is the public pages’ own: the safe answer filled, the other outlined, apart from it',
    { tag: ['@US-21'] },
    async ({ page }) => {
      await stubMyBookings(page, { upcoming: [PINCH] });
      await page.goto('/my/bookings');
      await cancelButton(page, 'Pinch pots').press('Enter');
      const safe = dialog(page).getByRole('button', { name: 'Keep my seat' });
      const other = dialog(page).getByRole('button', { name: 'Cancel booking' });
      await expect(safe).toHaveClass(/mat-mdc-unelevated-button/);
      await expect(other).toHaveClass(/mat-mdc-outlined-button/);
      await expect(safe).toHaveCSS('border-top-left-radius', '4px');
      await expect(dialog(page).getByRole('heading')).toHaveCSS('font-family', /Fraunces/);
      const [a, b] = [await safe.boundingBox(), await other.boundingBox()];
      expect(Math.max(b!.x - (a!.x + a!.width), b!.y - (a!.y + a!.height))).toBeGreaterThanOrEqual(12);
    },
  );

  // D8: long words, a narrow and short window, text at 200%.
  for (const height of [640, 256]) {
    test(
      `at 320x${height} with large text the title isn’t cut mid-word and the question opens at its start`,
      { tag: ['@US-21', '@a11y'] },
      async ({ page, expectAccessible }) => {
        const long = mine('b9', 'Extraordinarily-long Sgraffito masterclass', '2027-01-16T15:00:00Z');
        await stubMyBookings(page, { upcoming: [long] });
        await page.setViewportSize({ width: 320, height });
        await page.goto('/my/bookings');
        await expect(row(page, 'Sgraffito')).toBeVisible();
        await page.evaluate(() => (document.documentElement.style.fontSize = '200%'));
        const lines = await page.getByRole('heading', { level: 1 }).evaluate((h1) => {
          const text = h1.firstChild as Text;
          const range = document.createRange();
          const at = text.data.indexOf('bookings');
          range.setStart(text, at);
          range.setEnd(text, at + 'bookings'.length);
          return range.getClientRects().length;
        });
        expect(lines, '"bookings" on one line').toBe(1);
        await cancelButton(page, 'Extraordinarily-long').press('Enter');
        const question = dialog(page).getByRole('heading');
        // Where it all fits, the safe answer has the focus; where it doesn't, the question itself.
        await expect(dialog(page).locator(':focus')).toBeInViewport();
        await expect(question).toBeInViewport({ ratio: height === 640 ? 1 : 0.5 });
        const overflow = await dialog(page).evaluate((host) => {
          const surface = host.closest('.mat-mdc-dialog-surface') ?? host;
          return surface.scrollWidth - surface.clientWidth;
        });
        expect(overflow).toBeLessThanOrEqual(0);
        await expectAccessible();
        await page.keyboard.press('Tab');
        await expect(dialog(page).locator(':focus')).toBeInViewport();
      },
    );
  }

  test(
    'refused as too late: the words, the studio’s phone, the booking still there, no button',
    { tag: ['@US-21', '@AC-21.3', '@a11y'] },
    async ({ page, expectAccessible }) => {
      await stubMyBookings(page, {
        upcoming: [PINCH],
        cancel: (route) =>
          route.fulfill({
            status: 422,
            contentType: 'application/problem+json',
            json: { type: 'x/too-late-to-cancel', title: 'x', status: 422, studioPhone: '(212) 555-0147' },
          }),
      });
      await page.setViewportSize({ width: 320, height: 568 });
      await page.goto('/my/bookings');
      await page.evaluate(() => (document.documentElement.style.fontSize = '200%'));
      await cancel(page, 'Pinch pots');
      const said = row(page, 'Pinch pots').getByRole('group');
      await expect(said).toContainText('Too late to cancel online. Please contact the studio.');
      await expect(said.getByRole('link', { name: '(212) 555-0147' })).toBeVisible();
      await expect(said).toBeFocused();
      await expectInWindow(page, said);
      await expect(cancelButton(page, 'Pinch pots')).toHaveCount(0);
      await expect(row(page, 'Pinch pots')).toContainText('Booked');
      await expectAccessible();
    },
  );

  test('a lost answer is read back; nothing is sent twice', { tag: ['@US-21', '@AC-21.1'] }, async ({ page }) => {
    const stubs = await stubMyBookings(page, { upcoming: [PINCH] });
    stubs.cancel = (route, booking) => {
      stubs.drop(booking);
      return route.abort();
    };
    await page.goto('/my/bookings');
    // A browser reports the aborted request itself; it is the point of the test.
    page.removeAllListeners('console');
    await cancel(page, 'Pinch pots');
    await expect(outcome(page)).toContainText('No answer came back at first, so we checked.');
    expect(stubs.sent).toEqual(['b1']);
  });

  test(
    'not sure after a server error; the next press reads first',
    { tag: ['@US-21', '@AC-21.1', '@a11y'] },
    async ({ page, expectAccessible }) => {
      const stubs = await stubMyBookings(page, { upcoming: [PINCH] });
      stubs.cancel = (route) => problem(route, 500, 'internal-error');
      await page.goto('/my/bookings');
      await cancel(page, 'Pinch pots');
      await expect(outcome(page)).toContainText('still shows as booked');
      await expect(outcome(page)).toBeFocused();
      await expectAccessible();
      await expectNoSidewaysScroll(page, 'not sure');

      stubs.drop(PINCH); // it went through after all
      await cancel(page, 'Pinch pots');
      await expect(outcome(page)).toContainText('Booking cancelled');
      expect(stubs.sent).toEqual(['b1']);
    },
  );

  test('a class cancelled meanwhile is said, and nothing is sent', { tag: ['@US-21'] }, async ({ page }) => {
    const stubs = await stubMyBookings(page, { upcoming: [PINCH] });
    await page.goto('/my/bookings');
    await expect(row(page, 'Pinch pots')).toBeVisible();
    stubs.upcoming = [{ ...PINCH, status: 'CANCELLED_BY_STUDIO', cancellableOnline: false }];
    await cancel(page, 'Pinch pots');
    await expect(outcome(page)).toContainText('has been cancelled, so there is nothing for you to cancel');
    expect(stubs.sent).toEqual([]);
  });

  test(
    'cancelled by the studio between the read and the press: said as settled, with nothing to try again',
    { tag: ['@US-21'] },
    async ({ page }) => {
      const stubs = await stubMyBookings(page, { upcoming: [PINCH] });
      stubs.cancel = (route) => {
        stubs.upcoming = [];
        stubs.past = [{ ...PINCH, status: 'CANCELLED_BY_STAFF', cancellableOnline: false }];
        return problem(route, 422, 'booking-not-confirmed');
      };
      await page.goto('/my/bookings');
      await cancel(page, 'Pinch pots');
      await expect(outcome(page)).toContainText('The studio had already cancelled your booking for Pinch pots');
      await expect(row(page, 'Pinch pots')).toContainText('Cancelled by the studio');
      await expect(cancelButton(page, 'Pinch pots')).toHaveCount(0);
    },
  );

  test(
    'a booking that isn’t this person’s is not found (another customer’s id answers 404)',
    { tag: ['@US-21', '@AC-21.4'] },
    async ({ page }) => {
      const stubs = await stubMyBookings(page, { upcoming: [PINCH] });
      await page.goto('/my/bookings');
      await expect(row(page, 'Pinch pots')).toBeVisible();
      stubs.upcoming = [];
      await cancel(page, 'Pinch pots');
      await expect(outcome(page)).toContainText('We can’t find your booking for Pinch pots');
      expect(stubs.sent).toEqual([]);
    },
  );

  test(
    'another account signed in while the question is open: nothing is sent',
    { tag: ['@US-21'] },
    async ({ page }) => {
      const stubs = await stubMyBookings(page, { upcoming: [PINCH] });
      await page.goto('/my/bookings');
      await cancelButton(page, 'Pinch pots').press('Enter');
      stubs.user = BEN;
      stubs.upcoming = [];
      await dialog(page).getByRole('button', { name: 'Cancel booking' }).press('Enter');
      await expect(outcome(page)).toContainText('You’re now signed in as Ben Cole.');
      await expect(page.getByRole('main')).not.toContainText('Sat 16');
      expect(stubs.sent).toEqual([]);
    },
  );

  test(
    'on the class page: cancel, a seat is free, and it can be booked again; Back returns to My bookings',
    { tag: ['@US-21', '@AC-21.1', '@AC-21.5', '@a11y'] },
    async ({ page, expectAccessible }) => {
      const stubs = await stubClassPage(page, {
        booking: myBooking,
        details: classDetails({ seatsLeft: 0, availability: 'FULL' }),
      });
      await page.goto(CLASS_PATH);
      const card = page.getByRole('complementary');
      await expect(card).toContainText('Cancel online until Fri 15 Jan 2027, 10:00 AM EST.');
      await expect(card.getByRole('link', { name: 'See my bookings' })).toBeVisible();
      await card.getByRole('button', { name: 'Cancel booking' }).press('Enter');
      await expect(dialog(page).getByRole('button', { name: 'Keep my seat' })).toBeFocused();
      await dialog(page).getByRole('button', { name: 'Cancel booking' }).press('Enter');
      await expect(card.getByRole('status')).toContainText('Booking cancelled');
      await expect(card).toBeFocused();
      await expect(card).toContainText('1 seat left of 6');
      await expectAccessible();
      await expectNoSidewaysScroll(page, 'cancelled on the class page');
      await card.getByRole('button', { name: 'Book a seat' }).press('Enter');
      await expect(card.getByRole('status')).toContainText('Your seat is confirmed');
      await expect(card.getByRole('status')).not.toContainText('Booking cancelled');
      expect(stubs.cancels).toEqual(['b1']);
    },
  );

  test(
    'on the class page, too late is an alert with the phone and no button',
    { tag: ['@US-21', '@AC-21.3', '@a11y'] },
    async ({ page, expectAccessible }) => {
      const stubs = await stubClassPage(page, { booking: myBooking });
      stubs.cancel = (route) => problem(route, 422, 'too-late-to-cancel');
      await page.setViewportSize({ width: 320, height: 568 });
      await page.goto(CLASS_PATH);
      await page.evaluate(() => (document.documentElement.style.fontSize = '200%'));
      const card = page.getByRole('complementary');
      await card.getByRole('button', { name: 'Cancel booking' }).press('Enter');
      await dialog(page).getByRole('button', { name: 'Cancel booking' }).press('Enter');
      await expect(card.getByRole('alert')).toContainText('Too late to cancel online. Please contact the studio.');
      await expect(card.getByRole('button', { name: 'Cancel booking' })).toHaveCount(0);
      await expectInWindow(page, card.getByRole('alert').getByRole('heading'));
      await expectAccessible();
    },
  );
});
