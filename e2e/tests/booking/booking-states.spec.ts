import type { Page } from '@playwright/test';
import { BEN, CLASS_PATH, NOW, classDetails, myBooking, problem, stubClassPage } from '../../support/booking-stubs';
import { expectNoSidewaysScroll } from '../../support/layout';
import { expect, test } from '../../fixtures';

// US-18, US-19: the states of the class page a browser can't make a real server produce. The API is stubbed to the
// contract; the refusals themselves are decided and tested in the backend.

const card = (page: Page) => page.getByRole('complementary');
const book = (page: Page) => card(page).getByRole('button', { name: 'Book a seat' });

test.beforeEach(({ page }) => page.clock.setFixedTime(NOW));

test.describe('US-18 booking states', () => {
  test.use({ expectedHttpErrors: [400, 404, 409, 422, 500, 503] });

  test(
    'asks before booking what can’t be cancelled online, by keyboard, and sends nothing on "Go back"',
    { tag: ['@US-18', '@AC-18.4', '@a11y'] },
    async ({ page, expectAccessible }) => {
      const stubs = await stubClassPage(page, {
        details: classDetails({ cancellableOnlineIfBookedNow: false }),
      });
      await page.goto(CLASS_PATH);
      await expect(card(page)).toContainText(
        'This class starts in less than 24 hours, so this booking can’t be cancelled online.',
      );
      await expectAccessible();

      await card(page).getByRole('button', { name: 'Book anyway' }).press('Enter');
      await expect(page.getByRole('group', { name: 'Book Pinch pots on Sat 16 Jan, 10:00 AM EST?' })).toBeFocused();
      await expectAccessible();
      await expectNoSidewaysScroll(page, 'the question before booking');
      await card(page).getByRole('button', { name: 'Go back' }).press('Enter');
      await expect(card(page).getByRole('button', { name: 'Book anyway' })).toBeFocused();
      expect(stubs.sent).toHaveLength(0);

      await card(page).getByRole('button', { name: 'Book anyway' }).press('Enter');
      await card(page).getByRole('button', { name: 'Yes, book this seat' }).press('Enter');
      await expect(card(page).getByRole('status')).toContainText('Your seat is confirmed');
      await expect(card(page)).toBeFocused();
      expect(stubs.sent).toEqual([{ classId: 'c1' }]);
    },
  );

  for (const [slug, status, tag, after, message] of [
    ['class-full', 409, '@AC-19.1', { seatsLeft: 0, availability: 'FULL' }, 'This class has just filled up.'],
    ['class-started', 422, '@AC-18.5', { started: true }, 'This class has already started.'],
    [
      'class-cancelled',
      422,
      '@AC-18.6',
      { status: 'CANCELLED', availability: 'CANCELLED' },
      'This class has been cancelled.',
    ],
  ] as const)
    test(
      `a refusal (${slug}) is said as an alert, with a way on and nothing to press`,
      { tag: [tag === '@AC-19.1' ? '@US-19' : '@US-18', tag, '@a11y'] },
      async ({ page, expectAccessible }) => {
        const stubs = await stubClassPage(page);
        stubs.book = (route) => {
          stubs.details = classDetails(after);
          return problem(route, status, slug);
        };
        await page.goto(CLASS_PATH);
        await book(page).click();
        await expect(card(page).getByRole('alert')).toContainText(`${message} You haven’t been booked.`);
        await expect(card(page).getByRole('heading', { level: 3 })).toHaveText(
          slug === 'class-full' ? 'Class full' : 'Not booked',
        );
        await expect(card(page)).toBeFocused();
        // The class is read again, so its seats or its state follow what the refusal said.
        if (slug === 'class-full') await expect(card(page)).toContainText('Full');
        else await expect(card(page)).not.toContainText('seat left');
        await expect(card(page).getByRole('button')).toHaveCount(0);
        await expect(card(page).getByRole('link', { name: 'See other classes' })).toBeVisible();
        await expectAccessible();
        await expectNoSidewaysScroll(page, slug);
      },
    );

  test(
    'after booking on a small screen with large text, the confirmation is on screen from its heading',
    { tag: ['@US-18', '@a11y'] },
    async ({ page }) => {
      await page.setViewportSize({ width: 320, height: 640 });
      await stubClassPage(page);
      await page.goto(CLASS_PATH);
      await page.evaluate(() => (document.documentElement.style.fontSize = '200%'));
      await book(page).press('Enter');
      await expect(card(page).getByRole('heading', { name: 'Your seat is confirmed' })).toBeInViewport({ ratio: 1 });
      await expect(card(page)).toBeFocused();
    },
  );

  test(
    'after a failure on a small screen with large text, the problem is on screen and so is the focus (WCAG 2.4.7)',
    { tag: ['@US-18', '@a11y'] },
    async ({ page }) => {
      await page.setViewportSize({ width: 320, height: 640 });
      const stubs = await stubClassPage(page);
      stubs.book = (route) => problem(route, 500, 'internal-error');
      await page.goto(CLASS_PATH);
      await page.evaluate(() => (document.documentElement.style.fontSize = '200%'));
      await book(page).press('Enter');
      await expect(card(page).getByRole('heading', { name: 'We’re not sure yet' })).toBeInViewport({ ratio: 1 });
      // No room for the button below the message, so the message has the focus; the button is still there to be reached.
      await expect(page.locator(':focus')).toBeInViewport({ ratio: 1 });
      await expect(page.locator(':focus')).toHaveText('We’re not sure yet');
      await expect(card(page).getByRole('button', { name: 'Try again' })).toBeEnabled();
    },
  );

  test(
    'a class moved while the page was open is shown as it is now before it is booked',
    { tag: ['@US-18', '@a11y'] },
    async ({ page, expectAccessible }) => {
      const stubs = await stubClassPage(page);
      await page.goto(CLASS_PATH);
      await expect(book(page)).toBeVisible();
      stubs.details = classDetails({ startAt: '2027-01-16T23:00:00Z', endAt: '2027-01-17T01:00:00Z' });
      await book(page).click();
      await expect(card(page).getByRole('alert')).toContainText('This class has changed');
      await expect(card(page).getByRole('alert')).toContainText('6:00 PM');
      expect(stubs.sent).toHaveLength(0);
      await expectAccessible();
      await expectNoSidewaysScroll(page, 'a changed class');
      await book(page).click();
      await expect(card(page).getByRole('status')).toContainText('Your seat is confirmed');
      expect(stubs.sent).toHaveLength(1);
    },
  );

  test(
    'a busy server books nothing; the button keeps focus and one press sends once',
    { tag: ['@US-18', '@a11y'] },
    async ({ page, expectAccessible }) => {
      const stubs = await stubClassPage(page);
      const answerDefault = stubs.book;
      stubs.book = (route) => problem(route, 503, 'busy');
      await page.goto(CLASS_PATH);
      await book(page).press('Enter');
      await expect(card(page).getByRole('alert')).toContainText('so your seat wasn’t booked');
      const again = card(page).getByRole('button', { name: 'Try again' });
      await expect(again).toBeFocused();
      await expectAccessible();
      await expectNoSidewaysScroll(page, 'busy');
      stubs.book = answerDefault;
      await again.press('Enter');
      await expect(card(page).getByRole('status')).toContainText('Your seat is confirmed');
      expect(stubs.sent).toHaveLength(2);
    },
  );

  test(
    'a lost answer is read back: the seat was taken for this person after all',
    { tag: ['@US-18', '@AC-18.7'] },
    async ({ page }) => {
      const stubs = await stubClassPage(page);
      stubs.book = (route) => {
        stubs.booking = myBooking;
        return route.abort();
      };
      await page.goto(CLASS_PATH);
      // A browser reports the aborted request itself; it is the point of the test.
      page.removeAllListeners('console');
      await book(page).click();
      await expect(card(page).getByRole('status')).toContainText('Your seat is booked');
      await expect(card(page).getByRole('status')).toContainText('You can cancel until');
      await expect(card(page).getByRole('button')).toHaveCount(0);
      expect(stubs.sent).toHaveLength(1);
    },
  );

  test(
    'a lost answer with no booking found is checked again before anything is sent',
    { tag: ['@US-18', '@AC-18.7', '@a11y'] },
    async ({ page, expectAccessible }) => {
      const stubs = await stubClassPage(page);
      stubs.book = (route) => problem(route, 500, 'internal-error');
      await page.goto(CLASS_PATH);
      await book(page).click();
      await expect(card(page).getByRole('alert')).toContainText('We can’t see a booking for you yet.');
      await expectAccessible();
      await expectNoSidewaysScroll(page, 'lost answer');
      stubs.booking = myBooking; // it arrived late
      await card(page).getByRole('button', { name: 'Try again' }).click();
      await expect(card(page).getByRole('status')).toContainText('Your seat is booked');
      expect(stubs.sent).toHaveLength(1);
    },
  );

  test(
    'another account signed in meanwhile: nothing is booked for either, and the page says who is signed in',
    { tag: ['@US-18', '@a11y'] },
    async ({ page, expectAccessible }) => {
      const stubs = await stubClassPage(page);
      await page.goto(CLASS_PATH);
      await expect(book(page)).toBeVisible();
      stubs.user = BEN;
      await book(page).click();
      await expect(card(page).getByRole('alert')).toContainText('You’re now signed in as Ben Cole.');
      await expectAccessible();
      expect(stubs.sent).toHaveLength(0);
    },
  );

  test(
    'another account signs in while the booking is on its way: nothing of the first person is shown',
    { tag: ['@US-18', '@a11y'] },
    async ({ page, expectAccessible }) => {
      const stubs = await stubClassPage(page);
      let release = () => {};
      const held = new Promise<void>((resolve) => (release = resolve));
      stubs.book = async (route) => {
        await held;
        return route.fulfill({ status: 201, json: myBooking });
      };
      await page.goto(CLASS_PATH);
      await book(page).click();
      await expect.poll(() => stubs.sent.length).toBe(1);
      stubs.user = BEN;
      // What a browser fires when a tab comes back: the session is read again.
      await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
      await expect(card(page).getByRole('alert')).toContainText('You’re now signed in as Ben Cole.');
      const answered = page.waitForEvent('requestfinished', (request) => request.method() === 'POST');
      release();
      await answered;
      await expect(card(page).getByRole('button', { name: 'Book a seat' })).toBeVisible();
      await expect(card(page)).not.toContainText('ana@example.com');
      await expect(card(page)).not.toContainText('Your seat is confirmed');
      await expectAccessible();
    },
  );

  test(
    'an ended session leads to the signed-out page, which keeps the way back to the class',
    { tag: ['@US-18'] },
    async ({ page }) => {
      const stubs = await stubClassPage(page);
      await page.goto(CLASS_PATH);
      await expect(book(page)).toBeVisible();
      stubs.user = null;
      await book(page).click();
      await expect(page).toHaveURL(/\/signed-out\?return=%2Fclasses%2Fc1$/);
      expect(stubs.sent).toHaveLength(0);
    },
  );
});
