import type { Page, Route } from '@playwright/test';
import {
  ANA,
  BEN,
  CLASS_PATH,
  NOW,
  classDetails,
  fullClass,
  myBooking,
  stubClassPage,
} from '../../support/booking-stubs';
import { expectInWindow, expectNoSidewaysScroll } from '../../support/layout';
import { mine, stubMyBookings, waiting } from '../../support/my-bookings-stubs';
import { expect, test } from '../../fixtures';

// The account check (ADR-009), the booking and joining limits (AC-18.10, AC-26.10), a closed waitlist in My bookings and
// a session that ends during an action (SCR-17), with the API stubbed to the contract.

test.beforeEach(({ page }) => page.clock.setFixedTime(NOW));

const card = (page: Page) => page.getByRole('complementary');
const bookButton = (page: Page) => card(page).getByRole('button', { name: 'Book a seat' });
const joinButton = (page: Page) => card(page).getByRole('button', { name: 'Join the waitlist' });
const tryAgain = (page: Page) => card(page).getByRole('button', { name: 'Try again' });

const answer = (route: Route, status: number, slug: string, headers: Record<string, string> = {}) =>
  route.fulfill({
    status,
    headers,
    contentType: 'application/problem+json',
    json: { type: `x/${slug}`, title: 'x', status },
  });

/** 320px wide with 200% text, set before the page is used: what follows must be on screen. */
async function smallAndLarge(page: Page): Promise<void> {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.evaluate(() => (document.documentElement.style.fontSize = '200%'));
}

test.describe('another account has signed in', () => {
  test.use({ expectedHttpErrors: [409] });

  test(
    'booking: names the account the page showed, then says whose it is now; nothing is sent again',
    { tag: ['@US-18', '@AC-18.8', '@a11y'] },
    async ({ page, expectAccessible }) => {
      const stubs = await stubClassPage(page);
      const named: (string | undefined)[] = [];
      stubs.book = (route) => {
        named.push(route.request().headers()['x-account-id']);
        stubs.user = BEN;
        return answer(route, 409, 'different-account');
      };
      await page.goto(CLASS_PATH);
      await smallAndLarge(page);
      await bookButton(page).press('Enter');
      const alert = card(page).getByRole('alert');
      await expect(alert).toContainText('A different account is signed in');
      await expect(alert).toContainText('You haven’t been booked.');
      await expect(alert).toContainText('You’re now signed in as Ben Cole.');
      await expect(card(page)).toBeFocused();
      await expectInWindow(page, card(page).getByRole('heading', { name: 'A different account is signed in' }));
      expect(named).toEqual([ANA.id]);
      await expectAccessible();
      await expectNoSidewaysScroll(page, 'a different account');
    },
  );

  test('joining: nothing was changed', { tag: ['@US-26', '@a11y'] }, async ({ page, expectAccessible }) => {
    const stubs = await stubClassPage(page, { details: fullClass() });
    stubs.join = (route) => {
      stubs.user = BEN;
      return answer(route, 409, 'different-account');
    };
    await page.goto(CLASS_PATH);
    await joinButton(page).press('Enter');
    await expect(card(page).getByRole('alert')).toContainText('Nothing was changed.');
    await expect(card(page).getByRole('alert')).toContainText(
      'You’re now signed in as Ben Cole. If you join now, the place will be for Ben Cole.',
    );
    expect(stubs.joins).toHaveLength(1);
    await expectAccessible();
  });

  test(
    'cancelling in My bookings: the list is read again for the account signed in now',
    { tag: ['@US-21', '@a11y'] },
    async ({ page, expectAccessible }) => {
      const stubs = await stubMyBookings(page, { upcoming: [mine('b1', 'Pinch pots', '2027-01-16T15:00:00Z')] });
      stubs.cancel = (route) => {
        stubs.user = BEN;
        stubs.upcoming = [];
        return answer(route, 409, 'different-account');
      };
      await page.goto('/my/bookings');
      await page.getByRole('button', { name: /^Cancel booking: Pinch pots/ }).press('Enter');
      await page.getByRole('dialog').getByRole('button', { name: 'Cancel booking' }).press('Enter');
      const outcome = page.getByRole('group', { name: /A different account is signed in/ });
      await expect(outcome).toContainText('You’re now signed in as Ben Cole.');
      await expect(outcome).toContainText('Nothing was cancelled.');
      await expect(outcome).toBeFocused();
      await expect(page.getByRole('main').getByRole('listitem')).toHaveCount(0);
      await expectAccessible();
      await expectNoSidewaysScroll(page, 'a different account in My bookings');
    },
  );
});

test.describe('the limits', () => {
  test.use({ expectedHttpErrors: [429] });

  for (const [seconds, wait] of [
    ['720', '12 minutes'],
    ['7200', 'about 2 hours'],
  ]) {
    test(
      `booking over the limit says to try again in ${wait}, with the phone`,
      { tag: ['@US-18', '@AC-18.10', '@a11y'] },
      async ({ page, expectAccessible }) => {
        const stubs = await stubClassPage(page);
        const book = stubs.book;
        stubs.book = (route) => answer(route, 429, 'rate-limited', { 'Retry-After': seconds });
        await page.goto(CLASS_PATH);
        await smallAndLarge(page);
        await bookButton(page).press('Enter');
        await expect(tryAgain(page)).toHaveClass(/mat-mdc-outlined-button/);
        const alert = card(page).getByRole('alert');
        await expect(alert).toContainText(
          `You’ve booked very often in a short time, so your seat wasn’t booked. Try again in ${wait}, or call (212) 555-0147.`,
        );
        await expect(alert.getByRole('link', { name: '(212) 555-0147' })).toHaveAttribute('href', 'tel:2125550147');
        // With no room for both the button and what went wrong, the focus is on what went wrong (WCAG 2.4.7).
        await expectInWindow(page, alert.getByRole('heading', { name: 'Not booked' }));
        await expectAccessible();
        await expectNoSidewaysScroll(page, 'over the booking limit');
        stubs.book = book;
        await tryAgain(page).press('Enter');
        await expect(card(page).getByRole('status')).toContainText('Your seat is confirmed');
      },
    );
  }

  test(
    'joining over the limit says so in its own words',
    { tag: ['@US-26', '@AC-26.10', '@a11y'] },
    async ({ page, expectAccessible }) => {
      const stubs = await stubClassPage(page, { details: fullClass() });
      stubs.join = (route) => answer(route, 429, 'rate-limited', { 'Retry-After': '720' });
      await page.goto(CLASS_PATH);
      await joinButton(page).press('Enter');
      await expect(card(page).getByRole('alert')).toContainText(
        'You’ve joined waitlists very often in a short time, so you’re not on this one. Try again in 12 minutes, or call (212) 555-0147.',
      );
      await expect(tryAgain(page)).toBeFocused();
      await expectAccessible();
      await expectNoSidewaysScroll(page, 'over the joining limit');
    },
  );

  test('the proxy’s own 429 is a plain failure', { tag: ['@US-18'] }, async ({ page }) => {
    const stubs = await stubClassPage(page);
    stubs.book = (route) => route.fulfill({ status: 429, contentType: 'text/html', body: '<h1>429</h1>' });
    await page.goto(CLASS_PATH);
    await bookButton(page).press('Enter');
    await expect(card(page).getByRole('alert')).toContainText('Something went wrong, so your seat wasn’t booked.');
    await expect(card(page)).not.toContainText('very often');
  });
});

test.describe('My bookings by the server’s word', () => {
  test(
    'says that a waitlist has closed, with no way to leave it, whatever this device’s clock says',
    { tag: ['@US-20', '@a11y'] },
    async ({ page, expectAccessible }) => {
      await page.clock.setFixedTime(new Date('2020-01-01T00:00:00Z'));
      await stubMyBookings(page, {
        places: [waiting('e1', 'Hand building', '2027-01-23T15:00:00Z', { waitlistOpen: false })],
      });
      await page.goto('/my/bookings');
      const main = page.getByRole('main');
      await expect(main).toContainText(
        'The waitlist has closed. If a seat is free, anyone can book it on the class page.',
      );
      await expect(main).not.toContainText('The waitlist closes');
      await expect(page.getByRole('button', { name: /^Leave waitlist/ })).toHaveCount(0);
      await expectAccessible();
      await expectNoSidewaysScroll(page, 'a closed waitlist');
    },
  );
});

test.describe('the session ends during an action (SCR-17)', () => {
  const UNDER_WAY = 'Sign in to see whether it went through.';
  const IDLE = 'Sign in again to carry on where you left off.';

  test(
    'while booking: asks to see whether it went through',
    { tag: ['@US-18', '@a11y'] },
    async ({ page, expectAccessible }) => {
      const stubs = await stubClassPage(page);
      stubs.book = (route) => answer(route, 401, 'session-ended');
      await page.goto(CLASS_PATH);
      await bookButton(page).press('Enter');
      await expect(page.getByRole('heading', { level: 1, name: 'You’ve been signed out' })).toBeFocused();
      await expect(page.getByRole('main')).toContainText(UNDER_WAY);
      await expectAccessible();
      await expectNoSidewaysScroll(page, 'signed out during a booking');
    },
  );

  test('while joining', { tag: ['@US-26'] }, async ({ page }) => {
    const stubs = await stubClassPage(page, { details: fullClass() });
    stubs.join = (route) => answer(route, 401, 'session-ended');
    await page.goto(CLASS_PATH);
    await joinButton(page).press('Enter');
    await expect(page.getByRole('main')).toContainText(UNDER_WAY);
  });

  test('while cancelling', { tag: ['@US-21'] }, async ({ page }) => {
    const stubs = await stubClassPage(page, { booking: myBooking, details: classDetails() });
    stubs.cancel = (route) => answer(route, 401, 'session-ended');
    await page.goto(CLASS_PATH);
    await card(page).getByRole('button', { name: 'Cancel booking' }).press('Enter');
    await page.getByRole('dialog').getByRole('button', { name: 'Cancel booking' }).press('Enter');
    await expect(page.getByRole('main')).toContainText(UNDER_WAY);
  });

  test('before anything was sent, on the press', { tag: ['@US-18'] }, async ({ page }) => {
    const stubs = await stubClassPage(page);
    await page.goto(CLASS_PATH);
    await expect(bookButton(page)).toBeVisible();
    stubs.user = null;
    await bookButton(page).press('Enter');
    await expect(page.getByRole('main')).toContainText(UNDER_WAY);
    expect(stubs.sent).toEqual([]);
  });

  test('on an idle page the old words stay', { tag: ['@US-20'] }, async ({ page }) => {
    const stubs = await stubMyBookings(page);
    await page.goto('/my/bookings');
    await expect(page.getByRole('heading', { level: 1, name: 'My bookings' })).toBeVisible();
    stubs.user = null;
    // The tab comes back, and finds the session gone.
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await expect(page.getByRole('main')).toContainText(IDLE);
    await expect(page.getByRole('main')).not.toContainText(UNDER_WAY);
  });
});
