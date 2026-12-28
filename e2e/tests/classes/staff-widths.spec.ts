import type { Page } from '@playwright/test';
import { NOW } from '../../support/booking-stubs';
import { listItem, listPage } from '../../support/class-list';
import { ROSTER_PATH, booked, stubRoster } from '../../support/roster-stubs';
import { expect, tabKey, test } from '../../fixtures';

// The class list and the roster between a tablet and a small desktop, with the longest title the form takes: no button
// is cut off and no word is split (design review 3b, D5). The API is stubbed to the contract.

const TITLE = 'Wheel throwing and surface decoration for complete beginners, glazing included!!';
const WIDTHS = [860, 1024, 1100, 1280];

const PEOPLE = () => [
  booked('b1', 'Alexandra Montgomery-Okonjo', '(212) 555-0142'),
  booked('b2', 'Bartholomew Featherstonehaugh'),
];

async function stubList(page: Page): Promise<void> {
  await stubRoster(page);
  await page.route(/\/api\/v1\/staff\/classes(\?|$)/, (route) =>
    route.fulfill({
      json: listPage([
        listItem({ id: 'k1', title: TITLE, teacherName: 'Alexandra Montgomery-Okonjo' }),
        listItem({ id: 'k2', title: 'Pinch pots', status: 'CANCELLED' }),
      ]),
    }),
  );
}

/** Words on more than one line, and buttons or links that don't show in full. */
function faults(page: Page): Promise<{ split: string[]; cut: string[]; sideways: number }> {
  return page.getByRole('main').evaluate((main) => {
    const split: string[] = [];
    const texts = document.createTreeWalker(main, NodeFilter.SHOW_TEXT);
    for (let node = texts.nextNode(); node; node = texts.nextNode()) {
      // An address may break at its "@".
      if (node.parentElement?.closest('.visually-hidden, app-email-text, mat-icon')) continue;
      for (const word of (node.textContent ?? '').matchAll(/[\p{L}\d]+/gu)) {
        const range = document.createRange();
        range.setStart(node, word.index);
        range.setEnd(node, word.index + word[0].length);
        if (new Set([...range.getClientRects()].map((box) => Math.round(box.top))).size > 1) split.push(word[0]);
      }
    }
    const cut: string[] = [];
    for (const control of main.querySelectorAll<HTMLElement>('button, a[href]')) {
      const box = control.getBoundingClientRect();
      if (box.width === 0 || control.closest('.visually-hidden, details:not([open]) > :not(summary)')) continue;
      let left = 0;
      let right = document.documentElement.clientWidth;
      for (let parent = control.parentElement; parent; parent = parent.parentElement) {
        if (getComputedStyle(parent).overflowX === 'visible') continue;
        left = Math.max(left, parent.getBoundingClientRect().left);
        right = Math.min(right, parent.getBoundingClientRect().right);
      }
      // An icon button's touch target is larger than what is drawn of it: only words can be cut inside.
      // (An inline link has no width of its own to overflow: Firefox reports 0.)
      const overflows =
        !control.querySelector('mat-icon') && control.clientWidth > 0 && control.scrollWidth > control.clientWidth + 1;
      if (box.left < left - 0.5 || box.right > right + 0.5 || overflows) {
        cut.push(control.getAttribute('aria-label') ?? control.textContent?.trim() ?? control.tagName);
      }
    }
    const sideways = Math.max(
      0,
      ...[document.documentElement, ...main.querySelectorAll('.scroll')].map((e) => e.scrollWidth - e.clientWidth),
    );
    return { split, cut, sideways };
  });
}

/** The names of the next stops, in the order the Tab key reaches them. */
async function tabStops(page: Page, key: string, count: number): Promise<string[]> {
  const names: string[] = [];
  for (let stop = 0; stop < count; stop++) {
    await page.keyboard.press(key);
    names.push(
      await page.evaluate(() => {
        const at = document.activeElement;
        return (at?.getAttribute('aria-label') ?? at?.textContent ?? '').replace(/\s+/g, ' ').trim();
      }),
    );
  }
  return names;
}

test.beforeEach(({ page }) => page.clock.setFixedTime(NOW));

for (const width of WIDTHS) {
  test(
    `the class list at ${width}px: nothing cut, the menu beside its row, in reading order`,
    { tag: ['@US-11', '@a11y'] },
    async ({ page, browserName, expectAccessible }) => {
      await stubList(page);
      await page.setViewportSize({ width, height: 800 });
      await page.goto('/office/classes');
      const link = page.getByRole('link', { name: TITLE });
      await expect(link).toBeVisible();
      expect(await faults(page)).toEqual({ split: [], cut: [], sideways: 0 });
      await link.focus();
      expect(await tabStops(page, tabKey(browserName), 3)).toEqual([
        `Actions for ${TITLE}`,
        'Pinch pots',
        'Actions for Pinch pots',
      ]);
      const opener = page.getByRole('button', { name: `Actions for ${TITLE}` });
      await opener.click();
      const menu = page.getByRole('menu');
      await expect(menu).toBeVisible();
      // D6: the menu hangs on the button that opened it.
      await expect
        .poll(async () => {
          const [from, panel] = [(await opener.boundingBox())!, (await menu.boundingBox())!];
          return Math.abs(panel.x + panel.width - (from.x + from.width)) + Math.abs(panel.y - (from.y + from.height));
        })
        .toBeLessThan(8);
      await expectAccessible();
    },
  );

  test(
    `the roster at ${width}px: nothing cut, in reading order`,
    { tag: ['@US-22', '@a11y'] },
    async ({ page, browserName, expectAccessible }) => {
      await stubRoster(page, { title: TITLE, waiting: 2, bookings: PEOPLE() });
      await page.setViewportSize({ width, height: 800 });
      await page.goto(ROSTER_PATH);
      await expect(page.getByText('Bartholomew Featherstonehaugh').first()).toBeVisible();
      // Cards below 1100px, the tables (booked, waiting) from there.
      await expect(page.getByRole('table')).toHaveCount(width < 1100 ? 0 : 2);
      expect(await faults(page)).toEqual({ split: [], cut: [], sideways: 0 });
      await page.getByRole('button', { name: 'Cancel class', exact: true }).focus();
      await page.keyboard.press(tabKey(browserName));
      await expect(page.getByRole('button', { name: 'Book for a customer' })).toBeFocused();
      const person = (first: string, name: string, phone?: string) => [
        `${first}@example.com`,
        ...(phone ? [phone] : []),
        width < 1100 ? `More for ${name}` : `Cancel booking: ${name}`,
      ];
      const expected = [
        // The table's scrolling region is a stop of its own.
        ...(width < 1100 ? [] : ['Booked customers']),
        ...person('alexandra', 'Alexandra Montgomery-Okonjo', '(212) 555-0142'),
        ...person('bartholomew', 'Bartholomew Featherstonehaugh'),
      ];
      expect(await tabStops(page, tabKey(browserName), expected.length)).toEqual(expected);
      await expectAccessible();
    },
  );
}

test(
  'large text on a desk: the class table scrolls sideways and the class stays in view',
  { tag: ['@US-11'] },
  async ({ page }) => {
    await stubList(page);
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/office/classes');
    await expect(page.getByRole('link', { name: TITLE })).toBeVisible();
    await page.evaluate(() => (document.documentElement.style.fontSize = '200%'));
    const region = page.getByRole('region', { name: 'Class table' });
    const hidden = await region.evaluate((e) => ((e.scrollLeft = e.scrollWidth), e.scrollLeft));
    expect(hidden, 'the table has something to scroll').toBeGreaterThan(0);
    await expect(page.getByRole('link', { name: TITLE })).toBeInViewport({ ratio: 1 });
  },
);
