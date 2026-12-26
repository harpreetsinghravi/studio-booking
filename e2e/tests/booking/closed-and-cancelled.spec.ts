import type { Page } from '@playwright/test';
import { CLASS_PATH, NOW, classDetails, fullClass, place, stubClassPage } from '../../support/booking-stubs';
import { expectNoSidewaysScroll } from '../../support/layout';
import { mine, stubMyBookings, waiting } from '../../support/my-bookings-stubs';
import { expect, test } from '../../fixtures';

// US-29 and AC-31.2 as customers and visitors see them, and two faults carried from 3a (OI-L8, OI-L9). The API is
// stubbed to the contract; the closing run and the cancelling are the server's and are tested there.

const card = (page: Page) => page.getByRole('complementary');
const row = (page: Page, title: string) => page.getByRole('listitem').filter({ hasText: title });
const leaveDialog = (page: Page) => page.getByRole('dialog');
const settled = (page: Page) => expect(page.locator('app-confirm-dialog')).not.toHaveClass(/(^| )opening( |$)/);

test.beforeEach(({ page }) => page.clock.setFixedTime(NOW));

test.describe('US-31 a cancelled class', () => {
  test(
    'stands on the schedule as Cancelled, with nothing to book or join',
    { tag: ['@US-31', '@AC-31.2', '@a11y'] },
    async ({ page, expectAccessible }) => {
      await stubClassPage(page);
      const { description: _, ...summary } = classDetails({ status: 'CANCELLED', availability: 'CANCELLED' });
      await page.route(/\/api\/v1\/classes(\?|$)/, (route) =>
        route.fulfill({ json: { content: [summary], page: { number: 0, size: 20, totalElements: 1, totalPages: 1 } } }),
      );
      await page.goto('/');
      const entry = row(page, 'Pinch pots');
      await expect(entry).toContainText('Cancelled');
      await expect(entry).not.toContainText(/Waitlist|\$35/);
      await expect(entry.getByRole('link', { name: /Book a seat|Join the waitlist|See class/ })).toHaveCount(0);
      await expectAccessible();
      await expectNoSidewaysScroll(page, 'a cancelled class on the schedule');
    },
  );

  test(
    'says on its page that it is cancelled, and offers nothing',
    { tag: ['@US-31', '@AC-31.2', '@a11y'] },
    async ({ page, expectAccessible }) => {
      await stubClassPage(page, { details: classDetails({ status: 'CANCELLED', availability: 'CANCELLED' }) });
      await page.goto(CLASS_PATH);
      await expect(page.getByRole('main')).toContainText('This class has been cancelled.');
      await expect(card(page).getByRole('button')).toHaveCount(0);
      await expectAccessible();
      await expectNoSidewaysScroll(page, 'a cancelled class');
    },
  );
});

test.describe('US-29 a waitlist that closed without a seat', () => {
  test(
    'is listed under past items, beside a place ended by the studio',
    { tag: ['@US-29', '@AC-29.3', '@a11y'] },
    async ({ page, expectAccessible }) => {
      await stubMyBookings(page, {
        pastPlaces: [
          waiting('e1', 'Wheel throwing basics', '2027-01-04T16:00:00Z', { status: 'NOT_PROMOTED', position: null }),
          waiting('e2', 'Pinch pots', '2027-01-02T15:00:00Z', { status: 'CANCELLED_BY_STUDIO', position: null }),
        ],
      });
      await page.goto('/my/bookings');
      await expect(row(page, 'Wheel throwing basics')).toContainText('Waitlist closed, no seat');
      await expect(row(page, 'Pinch pots')).toContainText('Class cancelled');
      await expect(page.getByRole('main').getByRole('button')).toHaveCount(0);
      await expectAccessible();
      await expectNoSidewaysScroll(page, 'closed without a seat');
    },
  );
});

test.describe('OI-L8 a message names only what is on the page', () => {
  test(
    'on the class page, once the waitlist has closed under the person’s feet',
    { tag: ['@US-27', '@a11y'] },
    async ({ page, expectAccessible }) => {
      const stubs = await stubClassPage(page, { details: fullClass(), entry: place(2) });
      await page.goto(CLASS_PATH);
      await card(page).getByRole('button', { name: 'Leave the waitlist' }).press('Enter');
      stubs.entry = place(1);
      stubs.details = fullClass({ waitlistOpen: false });
      await settled(page);
      await leaveDialog(page).getByRole('button', { name: 'Leave waitlist' }).press('Enter');
      // D1: only the closed note, with the focus; nothing says they are still waiting.
      const closed = card(page).getByText('The waitlist has closed and you didn’t get a seat from it.');
      await expect(closed).toBeVisible();
      await expect(page.locator('.closed-place')).toBeFocused();
      await expect(card(page).getByRole('button', { name: 'Leave the waitlist' })).toHaveCount(0);
      await expect(card(page)).not.toContainText(/moved up|still on the waitlist|You can still leave/);
      expect(stubs.leaves).toEqual([]);
      await expectAccessible();
      await expectNoSidewaysScroll(page, 'moved up, waitlist closed');
    },
  );

  test(
    'on My bookings, a seat that has been cancelled since is not called yours',
    { tag: ['@US-28', '@a11y'] },
    async ({ page, expectAccessible }) => {
      const entry = waiting('e1', 'Pinch pots', '2027-01-16T15:00:00Z');
      const stubs = await stubMyBookings(page, { places: [entry] });
      await page.route('**/api/v1/me/class-states/*', (route) =>
        route.fulfill({ json: { classId: entry.classInfo.id, booking: null, waitlistEntry: null } }),
      );
      await page.goto('/my/bookings');
      await page.getByRole('button', { name: /^Leave waitlist: Pinch pots/ }).press('Enter');
      stubs.places = [{ ...entry, status: 'PROMOTED', position: null }];
      await settled(page);
      await leaveDialog(page).getByRole('button', { name: 'Leave waitlist' }).press('Enter');
      const said = page.getByRole('group', { name: /No longer on the waitlist/ });
      await expect(said).toBeFocused();
      await expect(page.getByRole('main')).not.toContainText('You have a seat');
      await expectAccessible();
    },
  );
});

// OI-L9: the mouse goes to the middle of the button and clicks there, as a person does.
test.describe('OI-L9 the question at phone width, with a mouse', () => {
  test.use({ viewport: { width: 390, height: 800 } });

  for (const where of ['the class page', 'My bookings']) {
    test(`leaving is answered by one click, on ${where}`, { tag: ['@US-27'] }, async ({ page }) => {
      const onClass = where === 'the class page';
      const stubs = onClass
        ? await stubClassPage(page, { details: fullClass(), entry: place(2) })
        : await stubMyBookings(page, { places: [waiting('e1', 'Pinch pots', '2027-01-16T15:00:00Z')] });
      await page.goto(onClass ? CLASS_PATH : '/my/bookings');
      await page.getByRole('button', { name: /^Leave/ }).click();
      const answer = leaveDialog(page).getByRole('button', { name: 'Leave waitlist' });
      await settled(page);
      const box = (await answer.boundingBox())!;
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await expect.poll(async () => (await answer.boundingBox())?.width).toBe(box.width);
      await page.mouse.down();
      await page.mouse.up();
      await expect(leaveDialog(page)).toHaveCount(0);
      await expect.poll(() => ('leaves' in stubs ? stubs.leaves : stubs.left).length).toBe(1);
    });
  }
});
