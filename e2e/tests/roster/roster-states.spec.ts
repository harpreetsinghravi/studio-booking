import { expectInWindow, expectNoSidewaysScroll } from '../../support/layout';
import { problem } from '../../support/booking-stubs';
import { ROSTER_PATH, stubRoster } from '../../support/roster-stubs';
import { expect, test } from '../../fixtures';

// US-22 and US-23: the class roster, with the API stubbed to the contract.

test.beforeEach(({ page }) => page.clock.setFixedTime(new Date('2027-01-15T23:00:00Z')));

test.describe('US-22 who is booked', () => {
  test.use({ expectedHttpErrors: [404] });

  test(
    'each customer with email, phone where given and booking time, and the count; reload keeps it',
    { tag: ['@US-22', '@AC-22.1', '@a11y'] },
    async ({ page, expectAccessible }) => {
      await stubRoster(page);
      await page.goto(ROSTER_PATH);
      await expect(page.getByRole('heading', { level: 1, name: 'Pinch pots' })).toBeVisible();
      await expect(page).toHaveTitle('Roster: Pinch pots | Fig Street Pottery back office');
      await expect(page.getByRole('main')).toContainText('2 / 6 booked');
      const ana = page.getByRole('row', { name: /Ana Ruiz/ });
      await expect(ana.getByRole('link', { name: 'ana@example.com' })).toHaveAttribute(
        'href',
        'mailto:ana@example.com',
      );
      await expect(ana.getByRole('link', { name: '555-0142' })).toHaveAttribute('href', 'tel:5550142');
      await expect(ana).toContainText('Mon 4 Jan, 9:12 AM');
      await expectAccessible();
      await page.reload();
      await expect(ana).toBeVisible();
    },
  );

  test(
    'on a handset the customers are cards, and cancelling sits under "More"',
    { tag: ['@US-22', '@US-23', '@AC-22.1', '@a11y'] },
    async ({ page, expectAccessible }) => {
      await page.setViewportSize({ width: 390, height: 844 });
      await stubRoster(page);
      await page.goto(ROSTER_PATH);
      const ana = page.getByRole('listitem').filter({ hasText: 'Ana Ruiz' });
      await expect(ana.getByRole('button')).toHaveCount(0);
      await ana.getByText('More').press('Enter');
      await expect(ana.getByRole('button', { name: 'Cancel booking: Ana Ruiz' })).toBeVisible();
      await expectAccessible();
      await expectNoSidewaysScroll(page, 'roster cards');
    },
  );

  test('says when nobody has booked', { tag: ['@US-22', '@AC-22.2', '@a11y'] }, async ({ page, expectAccessible }) => {
    await stubRoster(page, { bookings: [] });
    await page.goto(ROSTER_PATH);
    await expect(page.getByRole('main')).toContainText('No one has booked yet');
    await expectAccessible();
    await expectNoSidewaysScroll(page, 'empty roster');
  });

  test(
    'at 320px with large text the menu button’s focus ring is whole, above it too',
    { tag: ['@US-22', '@a11y'] },
    async ({ page }) => {
      await page.setViewportSize({ width: 320, height: 640 });
      await stubRoster(page, { status: 'CANCELLED' });
      await page.goto(ROSTER_PATH);
      await page.evaluate(() => (document.documentElement.style.fontSize = '200%'));
      const menu = page.getByRole('button', { name: 'Menu' });
      await menu.focus();
      const reach = await menu.evaluate((button) => {
        const style = getComputedStyle(button);
        return parseFloat(style.outlineWidth) + parseFloat(style.outlineOffset);
      });
      expect((await menu.boundingBox())!.y).toBeGreaterThanOrEqual(reach);
    },
  );

  test(
    'an id that names no class is "not found", with the way back',
    { tag: ['@US-22', '@a11y'] },
    async ({ page, expectAccessible }) => {
      await stubRoster(page);
      await page.goto('/office/classes/someone-else');
      await expect(page.getByRole('heading', { level: 1, name: 'We can’t find that class' })).toBeVisible();
      await expect(page.getByRole('main').getByRole('link', { name: 'Back to classes' })).toBeVisible();
      await expectAccessible();
    },
  );
});

test.describe('US-23 cancel for a customer', () => {
  test.use({ expectedHttpErrors: [422, 500] });

  test(
    'asks by name with the safe answer focused; cancels, says so and frees the seat',
    { tag: ['@US-23', '@AC-23.1', '@a11y'] },
    async ({ page, expectAccessible }) => {
      const stubs = await stubRoster(page);
      await page.goto(ROSTER_PATH);
      const button = page.getByRole('button', { name: 'Cancel booking: Ana Ruiz' });
      await button.press('Enter');
      const dialog = page.getByRole('dialog', { name: 'Cancel Ana Ruiz’s booking for Pinch pots?' });
      await expect(dialog).toContainText('Ana will be emailed and the seat becomes free to book.');
      await expect(dialog.getByRole('button', { name: 'Keep booking' })).toBeFocused();
      await expectAccessible();
      await page.keyboard.press('Escape');
      await expect(button).toBeFocused();
      expect(stubs.sent).toEqual([]);

      await button.press('Enter');
      await dialog.getByRole('button', { name: 'Cancel booking' }).press('Enter');
      const outcome = page.getByRole('group', { name: /Booking cancelled Ana Ruiz’s booking was cancelled\./ });
      await expect(outcome).toBeFocused();
      await expect(page.getByRole('row', { name: /Ana Ruiz/ })).toHaveCount(0);
      await expect(page.getByRole('main')).toContainText('1 / 6 booked');
      expect(stubs.sent).toEqual(['b1']);
      await expectAccessible();
    },
  );

  test(
    'a failure says they are still booked, in view at 320px with large text',
    { tag: ['@US-23', '@AC-23.1', '@a11y'] },
    async ({ page, expectAccessible }) => {
      await stubRoster(page, { cancel: (route) => problem(route, 500, 'internal-error') });
      await page.setViewportSize({ width: 320, height: 568 });
      await page.goto(ROSTER_PATH);
      await page.evaluate(() => (document.documentElement.style.fontSize = '200%'));
      const ana = page.getByRole('listitem').filter({ hasText: 'Ana Ruiz' });
      await ana.getByText('More').press('Enter');
      await ana.getByRole('button', { name: 'Cancel booking: Ana Ruiz' }).press('Enter');
      await page.getByRole('dialog').getByRole('button', { name: 'Cancel booking' }).press('Enter');
      const outcome = page.getByRole('group', { name: /We’re not sure yet/ });
      await expect(outcome).toContainText('Ana Ruiz still shows as booked.');
      await expect(outcome).toBeFocused();
      await expectInWindow(page, outcome);
      await expectAccessible();
    },
  );

  for (const width of [860, 1024, 1099, 1100, 1280])
    test(
      `names, dates and headings stay whole at ${width}px, with cards where the table has no room`,
      { tag: ['@US-22', '@AC-22.1'] },
      async ({ page }) => {
        await stubRoster(page);
        await page.setViewportSize({ width, height: 800 });
        await page.goto(ROSTER_PATH);
        await expect(page.getByText('Ben Okafor').first()).toBeVisible();
        await expect(page.getByRole('table')).toHaveCount(width < 1100 ? 0 : 1);
        const split = await page.getByRole('main').evaluate((main) => {
          // A word is split when its letters stand on more than one line.
          const found: string[] = [];
          const texts = document.createTreeWalker(main, NodeFilter.SHOW_TEXT);
          for (let node = texts.nextNode(); node; node = texts.nextNode()) {
            if (node.parentElement?.closest('.visually-hidden, app-email-text, mat-icon')) continue;
            for (const word of (node.textContent ?? '').matchAll(/[\p{L}\d]+/gu)) {
              const range = document.createRange();
              range.setStart(node, word.index);
              range.setEnd(node, word.index + word[0].length);
              if (new Set([...range.getClientRects()].map((box) => Math.round(box.top))).size > 1) found.push(word[0]);
            }
          }
          return found;
        });
        expect(split).toEqual([]);
      },
    );

  test(
    'a double click on "Cancel booking" leaves the question open and answers nothing',
    { tag: ['@US-23', '@AC-23.1'] },
    async ({ page }) => {
      const stubs = await stubRoster(page);
      await page.goto(ROSTER_PATH);
      await page.getByRole('button', { name: 'Cancel booking: Ana Ruiz' }).dblclick();
      const keep = page.getByRole('dialog').getByRole('button', { name: 'Keep booking' });
      await keep.click(); // only possible with the dialog there, once it takes clicks
      await expect(page.getByRole('dialog')).toHaveCount(0);
      expect(stubs.sent).toEqual([]);
    },
  );

  test(
    'the question is read first where the window can’t hold it all (320px, large text)',
    { tag: ['@US-23', '@a11y'] },
    async ({ page }) => {
      await stubRoster(page);
      await page.setViewportSize({ width: 320, height: 400 });
      await page.goto(ROSTER_PATH);
      await page.evaluate(() => (document.documentElement.style.fontSize = '200%'));
      const ana = page.getByRole('listitem').filter({ hasText: 'Ana Ruiz' });
      await ana.getByText('More').press('Enter');
      await ana.getByRole('button', { name: 'Cancel booking: Ana Ruiz' }).press('Enter');
      const dialog = page.getByRole('dialog');
      await expect(dialog.getByRole('heading')).toBeFocused();
      await expect(dialog.getByRole('heading')).toBeInViewport();
      await page.keyboard.press('Tab');
      await expect(dialog.getByRole('button', { name: 'Keep booking' })).toBeFocused();
    },
  );

  test(
    'once the class has started nothing can be cancelled, and it says why',
    { tag: ['@US-23', '@AC-23.2', '@a11y'] },
    async ({ page, expectAccessible }) => {
      await stubRoster(page, { started: true });
      await page.goto(ROSTER_PATH);
      await expect(page.getByRole('row', { name: /Ana Ruiz/ })).toBeVisible();
      await expect(page.getByRole('button', { name: /Cancel booking/ })).toHaveCount(0);
      await expect(page.getByRole('button', { name: 'Edit class' })).toHaveAccessibleDescription(
        /the class has started/,
      );
      await expectAccessible();
      await expectNoSidewaysScroll(page, 'started class');
    },
  );

  test(
    'a class that started while the page was open: refused, and said',
    { tag: ['@US-23', '@AC-23.2'] },
    async ({ page }) => {
      const stubs = await stubRoster(page);
      stubs.cancel = (route) => {
        stubs.started = true;
        return problem(route, 422, 'class-started');
      };
      await page.goto(ROSTER_PATH);
      await page.getByRole('button', { name: 'Cancel booking: Ana Ruiz' }).press('Enter');
      await page.getByRole('dialog').getByRole('button', { name: 'Cancel booking' }).press('Enter');
      await expect(page.getByRole('group', { name: /The class has started/ })).toBeVisible();
      await expect(page.getByRole('button', { name: /Cancel booking/ })).toHaveCount(0);
    },
  );
});
