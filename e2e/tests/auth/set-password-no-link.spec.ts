import { expect, test } from '../../fixtures';
import { expectNoSidewaysScroll } from '../../support/layout';

// SCR-07 "No link in the address" (OI-H6). The answers are stubbed, so no data and no email are needed.
const TOKEN = 'a'.repeat(43);
const HEADING = 'Open the link in your email again';

test.describe('set password: no link in the address', () => {
  let checks: number;

  test.beforeEach(async ({ page }) => {
    checks = 0;
    await page.route('**/api/v1/**', (route) =>
      route.fulfill({ status: 401, json: { type: 'about:blank', title: 'No', status: 401 } }),
    );
    await page.route('**/api/v1/studio', (route) =>
      route.fulfill({
        json: {
          name: 'Fig Street Pottery',
          addressLines: ['41 Fig Street'],
          phone: '(212) 555-0147',
          email: 'hello@example.com',
          timeZone: 'America/New_York',
        },
      }),
    );
    await page.route('**/api/v1/auth/link-checks', (route) => {
      checks++;
      return route.fulfill({ json: { state: 'VALID', purpose: 'CONFIRM_EMAIL', email: 'eve@example.com' } });
    });
    await page.route('**/api/v1/auth/password-sets', (route) => route.fulfill({ status: 204 }));
  });

  test(
    'opened by hand: says to open the emailed link, and sends nothing',
    { tag: ['@US-06', '@a11y'] },
    async ({ page, expectAccessible }) => {
      await page.goto('/set-password');
      const main = page.getByRole('main');
      await expect(page.getByRole('heading', { level: 1, name: HEADING })).toBeVisible();
      await expect(page).toHaveTitle(`${HEADING} | Fig Street Pottery`);
      await expect(main).toContainText('This page only works when it’s opened from the link in our email.');
      await expect(main).toContainText('If you’ve already chosen a password, sign in.');
      await expect(main).toContainText('Still stuck? Call the studio on (212) 555-0147.');
      await expect(main).not.toContainText('valid');
      await expect(main.getByRole('link', { name: 'sign in' })).toHaveAttribute('href', '/sign-in');
      expect(checks).toBe(0);
      await expectAccessible();
      await expectNoSidewaysScroll(page, 'no link');
    },
  );

  test(
    'a reload of the form asks for the emailed link; the token is kept nowhere',
    { tag: ['@US-06'] },
    async ({ page }) => {
      await page.goto(`/set-password#token=${TOKEN}`);
      await expect(page.getByRole('button', { name: 'Set password' })).toBeVisible();
      await expect(page).toHaveURL(/\/set-password$/);
      const kept = () =>
        page.evaluate(() => JSON.stringify([location.href, history.state, { ...localStorage }, { ...sessionStorage }]));
      expect(await kept()).not.toContain(TOKEN);

      await page.reload();
      await expect(page.getByRole('heading', { level: 1, name: HEADING })).toBeVisible();
      expect(checks).toBe(1);
      expect(await kept()).not.toContain(TOKEN);
    },
  );

  test(
    'Back after the password is set: the same state, with the focus on its heading',
    { tag: ['@US-06'] },
    async ({ page }) => {
      await page.goto(`/set-password#token=${TOKEN}`);
      await page.getByLabel('New password').fill('a long enough passphrase');
      await page.getByLabel('Confirm password').fill('a long enough passphrase');
      await page.getByRole('button', { name: 'Set password' }).click();
      await page.getByRole('main').getByRole('link', { name: 'Sign in' }).click();
      await expect(page.getByRole('heading', { level: 1, name: 'Sign in' })).toBeFocused();

      await page.goBack();
      await expect(page.getByRole('heading', { level: 1, name: HEADING })).toBeFocused();
      await expect(page).toHaveTitle(`${HEADING} | Fig Street Pottery`);
      await expect(page).toHaveURL(/\/set-password$/);
      expect(checks).toBe(1);
    },
  );

  for (const [state, url] of [
    ['no link', '/set-password'],
    ['not valid', `/set-password#token=${TOKEN.slice(0, 20)}`],
  ]) {
    test(
      `${state}: the full stop stays with the phone number at 320px, 200% text`,
      { tag: ['@US-06'] },
      async ({ page }) => {
        await page.setViewportSize({ width: 320, height: 640 });
        await page.goto(url);
        const phone = page.getByRole('main').getByRole('link', { name: '(212) 555-0147' });
        await expect(phone).toBeVisible();
        await page.evaluate(() => (document.documentElement.style.fontSize = '200%'));
        await page.evaluate(() => document.fonts.ready);

        // Where the character after the link is drawn, against the number's own box.
        const offset = await phone.evaluate((link) => {
          const paragraph = link.closest('p') as HTMLElement;
          const walker = document.createTreeWalker(paragraph, NodeFilter.SHOW_TEXT);
          walker.currentNode = link;
          let node = walker.nextNode() as Text | null;
          while (node && (link.contains(node) || !node.data.includes('.'))) node = walker.nextNode() as Text | null;
          if (!node) return null;
          const stop = document.createRange();
          stop.setStart(node, node.data.indexOf('.'));
          stop.setEnd(node, node.data.indexOf('.') + 1);
          const [dot, number] = [stop.getBoundingClientRect(), link.getBoundingClientRect()];
          const middle = dot.top + dot.height / 2;
          return { sameLine: middle > number.top && middle < number.bottom, after: dot.left - number.right };
        });
        expect(offset?.sameLine).toBe(true);
        expect(Math.abs(offset?.after ?? 99)).toBeLessThan(2);
        await expectNoSidewaysScroll(page, state);
      },
    );
  }

  test('a cut-off link still isn’t valid', { tag: ['@US-06'] }, async ({ page }) => {
    await page.goto(`/set-password#token=${TOKEN.slice(0, 20)}`);
    await expect(page.getByRole('heading', { level: 1, name: 'This link isn’t valid' })).toBeVisible();
    expect(checks).toBe(0);
  });
});
