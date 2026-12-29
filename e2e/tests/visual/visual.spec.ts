import type { Page } from '@playwright/test';
import {
  CLASS_PATH,
  NOW,
  classDetails,
  fullClass,
  myBooking,
  place,
  problem,
  stubClassPage,
} from '../../support/booking-stubs';
import { cancelledByCustomer, mine, stubMyBookings, waiting } from '../../support/my-bookings-stubs';
import { ROSTER_PATH, stubRoster } from '../../support/roster-stubs';
import { ACCOUNT_PATH, PASSWORD, stubAccount } from '../../support/account-stubs';
import { CONFIRM_PATH, MIRA, PROFILE_PATH, stubLink } from '../../support/credential-stubs';
import { ADMIN_STATE, expect, test } from '../../fixtures';

// Visual regression (G7): run only inside the Playwright image via `scripts/gate.sh e2e`, so baselines and
// comparisons share one rendering environment. Refresh deliberately: VISUAL_UPDATE=1 scripts/gate.sh e2e.
test.describe('visual', { tag: ['@visual'] }, () => {
  test('sign-in page', async ({ page }) => {
    await page.goto('/sign-in');
    await expect(page.getByRole('heading', { level: 1, name: 'Sign in' })).toBeVisible();
    await expect(page).toHaveScreenshot('sign-in.png', { fullPage: true });
  });

  test('forgot-password page', async ({ page }) => {
    await page.goto('/forgot-password');
    await expect(page.getByRole('heading', { level: 1, name: 'Reset your password' })).toBeVisible();
    await expect(page.getByRole('contentinfo')).toContainText('Fig Street Pottery');
    await expect(page).toHaveScreenshot('forgot-password.png', { fullPage: true });
  });

  test('sign-up page', async ({ page }) => {
    await page.goto('/sign-up');
    await expect(page.getByRole('heading', { level: 1, name: 'Create an account' })).toBeVisible();
    await expect(page.getByRole('contentinfo')).toContainText('Fig Street Pottery');
    await expect(page).toHaveScreenshot('sign-up.png', { fullPage: true });
  });

  // A fixed answer: a real link would differ every run and be used up by the first.
  test('set-password page from a sign-up link', async ({ page }) => {
    await page.route('**/api/v1/auth/link-checks', (route) =>
      route.fulfill({ json: { state: 'VALID', purpose: 'CONFIRM_EMAIL', email: 'eve@example.com' } }),
    );
    await page.goto(`/set-password#token=${'a'.repeat(43)}`);
    await expect(page.getByRole('button', { name: 'Set password' })).toBeVisible();
    await expect(page.getByRole('contentinfo')).toContainText('Fig Street Pottery');
    await expect(page).toHaveScreenshot('set-password-sign-up.png', { fullPage: true });
  });

  // OI-H6: the address without a link. No link is checked, so only the studio's details come from the API.
  test('set-password page without a link', async ({ page }) => {
    let checks = 0;
    await page.route('**/api/v1/auth/link-checks', (route) => {
      checks++;
      return route.fulfill({ json: { state: 'INVALID' } });
    });
    await page.goto('/set-password');
    await expect(page.getByRole('heading', { level: 1, name: 'Open the link in your email again' })).toBeVisible();
    await expect(page.getByRole('main')).toContainText('Still stuck? Call the studio on');
    await expect(page.getByRole('contentinfo')).toContainText('Fig Street Pottery');
    expect(checks).toBe(0);
    await expect(page).toHaveScreenshot('set-password-no-link.png', { fullPage: true });
  });

  // The public pages from fixed data and a fixed clock: the shared database's classes would differ every run.
  test.describe('public pages', () => {
    const item = (
      id: string,
      title: string,
      startAt: string,
      endAt: string,
      seatsLeft: number,
      status: string,
      priceUsd: string | null = '45.00',
    ) => ({
      id,
      title,
      startAt,
      startLocal: startAt.slice(0, 16),
      endAt,
      durationMinutes: 120,
      teacherName: 'Mira Chen',
      capacity: 8,
      seatsLeft,
      status,
      availability: status === 'CANCELLED' ? 'CANCELLED' : seatsLeft === 0 ? 'FULL' : 'AVAILABLE',
      waitlistOpen: status === 'SCHEDULED' && seatsLeft === 0,
      priceUsd,
      promotionCutoff: new Date(Date.parse(startAt) - 2 * 3_600_000).toISOString(),
    });
    const wheel = item('c1', 'Wheel throwing basics', '2027-01-12T23:30:00Z', '2027-01-13T01:30:00Z', 3, 'SCHEDULED');
    const content = [
      wheel,
      item('c2', 'Pinch pots', '2027-01-16T15:00:00Z', '2027-01-16T17:00:00Z', 0, 'SCHEDULED', '35.00'),
      item('c3', 'Glazing workshop', '2027-01-22T00:00:00Z', '2027-01-22T02:00:00Z', 1, 'SCHEDULED', null),
      item('c4', 'Tile making and glaze tests', '2027-01-24T15:00:00Z', '2027-01-24T17:00:00Z', 8, 'CANCELLED'),
    ];

    test.beforeEach(async ({ page }) => {
      await page.clock.setFixedTime(new Date('2027-01-04T15:00:00Z'));
    });

    test('schedule', async ({ page }) => {
      await page.route(/\/api\/v1\/classes(\?|$)/, (route) =>
        route.fulfill({ json: { content, page: { number: 0, size: 20, totalElements: 4, totalPages: 1 } } }),
      );
      await page.goto('/');
      await expect(page.getByRole('heading', { level: 3, name: 'Pinch pots' })).toBeVisible();
      await expect(page.getByRole('contentinfo')).toContainText('Fig Street Pottery');
      await expect(page).toHaveScreenshot('schedule.png', { fullPage: true });
    });

    test('class details', async ({ page }) => {
      await page.route('**/api/v1/classes/c1', (route) =>
        route.fulfill({
          json: {
            ...wheel,
            description:
              'Centre a ball of clay, open it, pull up the walls. By the end of the evening you will have thrown two small bowls.',
            started: false,
            cancelByIfBookedNow: '2027-01-11T23:30:00Z',
            cancellableOnlineIfBookedNow: true,
          },
        }),
      );
      await page.goto('/classes/c1');
      await expect(page.getByRole('complementary')).toContainText('3 seats left of 8');
      await expect(page.getByRole('contentinfo')).toContainText('Fig Street Pottery');
      await expect(page).toHaveScreenshot('class-details.png', { fullPage: true });
    });
  });

  // US-18, US-19: the class page's booking states, from fixed answers.
  test.describe('booking', () => {
    test.use({ expectedHttpErrors: [409] });
    test.beforeEach(({ page }) => page.clock.setFixedTime(NOW));
    const card = (page: Page) => page.getByRole('complementary');
    const picture = async (page: Page, name: string) => {
      await expect(page.getByRole('contentinfo')).toContainText('Fig Street Pottery');
      await page.mouse.move(-1, -1);
      await expect(page).toHaveScreenshot(`${name}.png`, { fullPage: true });
    };

    test('seat confirmed', async ({ page }) => {
      await stubClassPage(page);
      await page.goto(CLASS_PATH);
      await card(page).getByRole('button', { name: 'Book a seat' }).click();
      await expect(card(page)).toContainText('Your seat is confirmed');
      await picture(page, 'class-seat-confirmed');
    });

    test('the question before a booking that can’t be cancelled online', async ({ page }) => {
      await stubClassPage(page, { details: classDetails({ cancellableOnlineIfBookedNow: false }) });
      await page.goto(CLASS_PATH);
      await card(page).getByRole('button', { name: 'Book anyway' }).click();
      await expect(page.getByRole('group', { name: 'Book Pinch pots on' })).toBeFocused();
      await picture(page, 'class-booking-question');
    });

    test('just filled up', async ({ page }) => {
      const stubs = await stubClassPage(page);
      stubs.book = (route) => {
        stubs.details = classDetails({ seatsLeft: 0, availability: 'FULL' });
        return problem(route, 409, 'class-full');
      };
      await page.goto(CLASS_PATH);
      await card(page).getByRole('button', { name: 'Book a seat' }).click();
      await expect(card(page)).toContainText('Full');
      await picture(page, 'class-filled-up');
    });
  });

  // US-20 to US-23: cancelling and the roster, from fixed answers.
  test.describe('cancelling', () => {
    const PINCH = mine('b1', 'Pinch pots', '2027-01-16T15:00:00Z');
    const past = [cancelledByCustomer(mine('p1', 'Coil-built vessels', '2027-01-02T15:00:00Z'))];
    const picture = async (page: Page, name: string) => {
      await page.mouse.move(-1, -1);
      await expect(page).toHaveScreenshot(`${name}.png`, { fullPage: true });
    };
    test.beforeEach(({ page }) => page.clock.setFixedTime(NOW));

    test('My bookings', async ({ page }) => {
      await stubMyBookings(page, { upcoming: [PINCH], past });
      await page.goto('/my/bookings');
      await expect(page.getByRole('main')).toContainText('Cancel online until');
      await expect(page.getByRole('contentinfo')).toContainText('Fig Street Pottery');
      await picture(page, 'my-bookings');
    });

    test('My bookings after a cancellation', async ({ page }) => {
      await stubMyBookings(page, { upcoming: [PINCH], past });
      await page.goto('/my/bookings');
      await page.getByRole('button', { name: /^Cancel booking: Pinch pots/ }).click();
      await page.getByRole('dialog').getByRole('button', { name: 'Cancel booking' }).click();
      await expect(page.getByRole('group', { name: /Booking cancelled/ })).toBeFocused();
      await expect(page.getByRole('contentinfo')).toContainText('Fig Street Pottery');
      await picture(page, 'my-bookings-cancelled');
    });

    test('a booked class, with cancelling', async ({ page }) => {
      await stubClassPage(page, { booking: myBooking });
      await page.goto(CLASS_PATH);
      await expect(page.getByRole('button', { name: 'Cancel booking' })).toBeVisible();
      await expect(page.getByRole('contentinfo')).toContainText('Fig Street Pottery');
      await picture(page, 'class-booked');
    });

    test('the class roster', async ({ page }) => {
      await stubRoster(page);
      await page.goto(ROSTER_PATH);
      await expect(page.getByRole('row', { name: /Ana Ruiz/ })).toBeVisible();
      await picture(page, 'class-roster');
    });
  });

  // US-31, from fixed answers.
  test.describe('cancelling a class', () => {
    test.beforeEach(({ page }) => page.clock.setFixedTime(NOW));

    test('the question', async ({ page }) => {
      await stubRoster(page, { waiting: 2 });
      await page.goto(ROSTER_PATH);
      await page.getByRole('button', { name: 'Cancel class' }).click();
      await expect(page.getByRole('dialog')).toContainText('will be emailed');
      await expect(page.locator('app-cancel-class-dialog')).not.toHaveClass(/(^| )opening( |$)/);
      await page.mouse.move(-1, -1);
      await expect(page).toHaveScreenshot('class-cancel-question.png');
    });

    test('a cancelled class', async ({ page }) => {
      await stubRoster(page, { status: 'CANCELLED', bookings: [] });
      await page.goto(ROSTER_PATH);
      await expect(page.getByRole('main')).toContainText('Nobody was booked on it.');
      await expect(page).toHaveScreenshot('class-roster-cancelled.png', { fullPage: true });
    });
  });

  // SCR-09, from fixed answers.
  test.describe('My account', () => {
    test.beforeEach(({ page }) => page.clock.setFixedTime(NOW));

    test('My account', async ({ page }) => {
      await stubAccount(page);
      await page.goto(ACCOUNT_PATH);
      await expect(page.getByRole('main')).toContainText('Your 2 bookings');
      await expect(page.getByRole('contentinfo')).toContainText('Fig Street Pottery');
      await expect(page).toHaveScreenshot('my-account.png', { fullPage: true });
    });

    test('the question before closing an account', async ({ page }) => {
      await stubAccount(page);
      await page.goto(ACCOUNT_PATH);
      await page.getByLabel('Enter your password to confirm').fill(PASSWORD);
      await page.getByRole('button', { name: 'Close my account…' }).click();
      await expect(page.locator('app-confirm-dialog')).not.toHaveClass(/(^| )opening( |$)/);
      await page.mouse.move(-1, -1);
      await expect(page).toHaveScreenshot('account-close-question.png');
    });
  });

  // SCR-05 and SCR-16, from fixed answers.
  test.describe('email link and staff profile', () => {
    test.beforeEach(({ page }) => page.clock.setFixedTime(NOW));

    test('the page of an email link', async ({ page }) => {
      await stubLink(page);
      await page.goto(CONFIRM_PATH);
      await expect(page.getByRole('button', { name: 'Confirm this address' })).toBeVisible();
      await expect(page).toHaveScreenshot('confirm-email.png', { fullPage: true });
    });

    test('the staff profile', async ({ page }) => {
      await stubLink(page, { user: MIRA });
      await page.goto(PROFILE_PATH);
      await expect(page.getByRole('main')).toContainText('Signed in as Mira Chen');
      await expect(page).toHaveScreenshot('staff-profile.png', { fullPage: true });
    });
  });

  // US-32, US-33, US-24 and the teacher filter, from fixed answers.
  test.describe('waitlist on the roster, attendance and booking for a customer', () => {
    test.beforeEach(({ page }) => page.clock.setFixedTime(NOW));
    const picture = async (page: Page, name: string) => {
      await page.mouse.move(-1, -1);
      await expect(page).toHaveScreenshot(`${name}.png`, { fullPage: true });
    };

    test('a roster with a waitlist', async ({ page }) => {
      await stubRoster(page, { waiting: 2 });
      await page.goto(ROSTER_PATH);
      await expect(page.getByRole('heading', { name: 'Waitlist (2)' })).toBeVisible();
      // Down to the people who wait: the picture is of them.
      await page.getByRole('table').last().getByRole('row').last().scrollIntoViewIfNeeded();
      await picture(page, 'class-roster-waitlist');
    });

    test('attendance', async ({ page }) => {
      await stubRoster(page, { started: true });
      await page.goto(ROSTER_PATH);
      await expect(page.getByRole('radio')).toHaveCount(4);
      await expect(page.getByRole('main')).toContainText('Nobody is waiting');
      await picture(page, 'class-roster-attendance');
    });

    test('booking for a customer', async ({ page }) => {
      await stubRoster(page);
      await page.goto(ROSTER_PATH);
      await page.getByRole('button', { name: 'Book for a customer' }).click();
      const dialog = page.getByRole('dialog');
      await expect(page.locator('app-book-for-customer-dialog')).not.toHaveClass(/(^| )opening( |$)/);
      await dialog.getByLabel('Find a customer').fill('car');
      await dialog.getByRole('radio', { name: /Cara Diaz/ }).check();
      await expect(dialog.getByRole('button', { name: 'Book Cara Diaz' })).toBeVisible();
      await page.mouse.move(-1, -1);
      await expect(page).toHaveScreenshot('class-book-for-customer.png');
    });
  });

  // US-26 to US-28: the waitlist, from fixed answers.
  test.describe('waitlist', () => {
    test.beforeEach(({ page }) => page.clock.setFixedTime(NOW));
    const picture = async (page: Page, name: string) => {
      await expect(page.getByRole('contentinfo')).toContainText('Fig Street Pottery');
      await page.mouse.move(-1, -1);
      await expect(page).toHaveScreenshot(`${name}.png`, { fullPage: true });
    };

    test('a full class with its waitlist open', async ({ page }) => {
      await stubClassPage(page, { details: fullClass() });
      await page.goto(CLASS_PATH);
      await expect(page.getByRole('button', { name: 'Join the waitlist' })).toBeVisible();
      await picture(page, 'class-full-waitlist');
    });

    test('just joined', async ({ page }) => {
      await stubClassPage(page, { details: fullClass() });
      await page.goto(CLASS_PATH);
      await page.getByRole('button', { name: 'Join the waitlist' }).click();
      await expect(page.getByRole('complementary')).toContainText('You’re number 1 on the waitlist');
      await picture(page, 'class-waitlist-joined');
    });

    test('on the waitlist', async ({ page }) => {
      await stubClassPage(page, { details: fullClass(), entry: place(2) });
      await page.goto(CLASS_PATH);
      await expect(page.getByRole('button', { name: 'Leave the waitlist' })).toBeVisible();
      await picture(page, 'class-waitlist-waiting');
    });

    test('My bookings with a place and a seat from the waitlist', async ({ page }) => {
      await stubMyBookings(page, {
        upcoming: [mine('b1', 'Pinch pots', '2027-01-16T15:00:00Z', { source: 'PROMOTION' })],
        places: [waiting('e1', 'Hand building', '2027-01-23T15:00:00Z')],
      });
      await page.goto('/my/bookings');
      await expect(page.getByRole('main')).toContainText('Waitlist position 2');
      await picture(page, 'my-bookings-waitlist');
    });
  });

  test('privacy notice', async ({ page }) => {
    await page.goto('/privacy');
    await expect(page.getByRole('heading', { level: 1, name: 'Privacy notice' })).toBeVisible();
    await expect(page.getByRole('contentinfo')).toContainText('Fig Street Pottery');
    await expect(page.getByRole('main')).toContainText('hello@example.com');
    await expect(page).toHaveScreenshot('privacy.png', { fullPage: true });
  });

  test.describe('signed in', () => {
    test.use({ storageState: ADMIN_STATE });

    // Fixed data and clock: the shared database's classes would differ every run.
    test('class list', async ({ page }) => {
      await page.clock.setFixedTime(new Date('2027-01-07T15:00:00Z'));
      const row = (id: string, title: string, startAt: string, confirmedCount: number, waitingCount: number) => ({
        id,
        title,
        startAt,
        startLocal: startAt.slice(0, 16),
        durationMinutes: 120,
        priceUsd: '35.00',
        teacherName: 'Mira Chen',
        promotionCutoff: new Date(Date.parse(startAt) - 7_200_000).toISOString(),
        capacity: 8,
        confirmedCount,
        waitingCount,
        status: 'SCHEDULED',
        started: false,
      });
      const content = [
        row('c1', 'Wheel throwing basics', '2027-01-08T23:30:00Z', 8, 2),
        row('c2', 'Pinch pots', '2027-01-16T15:00:00Z', 5, 0),
        row('c3', 'Glazing workshop', '2027-01-22T00:00:00Z', 0, 0),
      ];
      await page.route(/\/api\/v1\/staff\/classes\?/, (route) =>
        route.fulfill({ json: { content, page: { number: 0, size: 10, totalElements: 3, totalPages: 1 } } }),
      );
      // The toolbar names whoever is signed in: a fixed person, so that the picture doesn't depend on the stack.
      await page.route('**/api/v1/auth/me', (route) =>
        route.fulfill({
          json: { id: 'u1', name: 'Olu Adeyemi', email: 'owner@example.com', role: 'ADMIN' },
        }),
      );
      await page.goto('/office/classes');
      await expect(page.getByRole('row').filter({ hasText: 'Pinch pots' })).toBeVisible();
      await page.mouse.move(-1, -1);
      await expect(page).toHaveScreenshot('class-list.png', { fullPage: true });
    });
  });
});
