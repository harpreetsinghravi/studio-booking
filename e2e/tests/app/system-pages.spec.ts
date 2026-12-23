import { expect, signInAsAdmin, tabKey, test } from '../../fixtures';

test.describe('SCR-17 system pages and shells', () => {
  test('an unknown public page says so, with a way back', { tag: ['@a11y'] }, async ({ page, expectAccessible }) => {
    await page.goto('/no-such-page');
    await expect(page.getByRole('heading', { level: 1, name: 'We can’t find that page' })).toBeVisible();
    await expect(page).toHaveTitle(/^Page not found \| .+/);
    await expect(page.getByRole('link', { name: 'See the schedule' })).toBeVisible();
    await expectAccessible();
  });

  test(
    'an unknown back-office page says so inside the back-office shell',
    { tag: ['@a11y'] },
    async ({ page, expectAccessible }) => {
      await signInAsAdmin(page);
      await page.goto('/office/no-such-page');
      await expect(page.getByRole('heading', { level: 1, name: 'We can’t find that page' })).toBeVisible();
      await expect(page.getByRole('navigation', { name: 'Back office' })).toBeVisible();
      await expect(page.getByRole('link', { name: 'Back to overview' })).toBeVisible();
      await expectAccessible();
    },
  );

  test(
    'the public shell has the demo notice, landmarks and studio contact details',
    { tag: ['@smoke'] },
    async ({ page }) => {
      await page.goto('/sign-in');
      await expect(page.getByText('Demo studio. Classes, teachers and people are sample data.')).toBeVisible();
      await expect(page.getByRole('banner')).toBeVisible();
      await expect(page.getByRole('main')).toBeVisible();
      const footer = page.getByRole('contentinfo');
      await expect(footer.getByRole('link', { name: /^\(\d{3}\) \d{3}-\d{4}$/ })).toHaveAttribute(
        'href',
        /^tel:\+?\d+$/,
      );
      await expect(footer.getByRole('link', { name: /@/ })).toHaveAttribute('href', /^mailto:/);
    },
  );

  test('the skip link moves focus to the main content', async ({ page, browserName }) => {
    await page.goto('/sign-in');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await page.keyboard.press(tabKey(browserName));
    const skip = page.getByRole('link', { name: 'Skip to the main content' });
    await expect(skip).toBeFocused();
    await skip.press('Enter');
    await expect(page.getByRole('main')).toBeFocused();
    await expect(page).toHaveURL(/\/sign-in$/);
  });

  test('the back-office shell has a skip link, a toolbar Sign out and the signed-in name', async ({
    page,
    browserName,
  }) => {
    await signInAsAdmin(page);
    await expect(page.getByRole('banner').getByRole('button', { name: 'Sign out' })).toBeVisible();

    // Signing in moved focus to the page heading; the skip link is the first stop of a fresh page load.
    await page.goto('/office/staff');
    await expect(page.getByRole('heading', { level: 1, name: 'Staff accounts' })).toBeVisible();
    await page.keyboard.press(tabKey(browserName));
    const skip = page.getByRole('link', { name: 'Skip to the main content' });
    await expect(skip).toBeFocused();
    await skip.press('Enter');
    await expect(page.getByRole('main')).toBeFocused();
    await expect(page).toHaveURL(/\/office\/staff$/);
  });

  // OI-B10: a 0.01 ms transition on every element made a visibility change spread one nested level per frame.
  test('with reduced motion, the navigation shows a link and its label in the same frame', async ({ page }) => {
    await signInAsAdmin(page);
    const early = await page.locator('#office-nav').evaluate(async (nav) => {
      const link = nav.querySelector('a')!;
      const label = nav.querySelector('[matlistitemtitle]')!;
      const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));
      nav.style.setProperty('visibility', 'hidden', 'important');
      for (let i = 0; i < 20; i++) await frame();
      const hidden = getComputedStyle(label).visibility;
      nav.style.setProperty('visibility', 'visible', 'important');
      let framesWithoutLabel = 0;
      for (let i = 0; i < 20; i++) {
        await frame();
        if (getComputedStyle(link).visibility === 'visible' && getComputedStyle(label).visibility !== 'visible') {
          framesWithoutLabel++;
        }
      }
      nav.style.removeProperty('visibility');
      return { hidden, framesWithoutLabel };
    });
    expect(early).toEqual({ hidden: 'hidden', framesWithoutLabel: 0 });
  });

  test('route changes move focus to the page heading', async ({ page }) => {
    await signInAsAdmin(page);
    await page.getByRole('navigation', { name: 'Back office' }).getByRole('link', { name: 'Staff accounts' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Staff accounts' })).toBeFocused();
  });

  test.describe('handset', () => {
    test.use({ viewport: { width: 390, height: 800 } });

    // N-4: Material reads the setting once and then waits for the drawer's `transitionend`, which must still come.
    test('the drawer still works when reduced motion is turned on while the app is open', async ({ page }) => {
      await page.emulateMedia({ reducedMotion: 'no-preference' });
      await signInAsAdmin(page);
      // Material switches the drawer's transitions on 200 ms after the shell appears; opened earlier, it waits for none.
      await expect(page.locator('.mat-drawer-container')).toHaveClass(/mat-drawer-transition/);
      const menu = page.getByRole('button', { name: 'Menu' });
      const drawer = page.locator('#office-nav');

      await page.emulateMedia({ reducedMotion: 'reduce' });
      for (let round = 0; round < 2; round++) {
        await menu.click();
        await expect(drawer.locator(':focus')).toHaveCount(1); // fails here without the rule in styles.scss
        await page.keyboard.press('Escape');
        await expect(menu).toHaveAttribute('aria-expanded', 'false');
        await expect(drawer).toBeHidden();
        await expect(menu).toBeFocused();
      }
    });

    test(
      'Sign out is in the toolbar and in the drawer (DI-04)',
      { tag: ['@smoke', '@a11y'] },
      async ({ page, expectAccessible }) => {
        await signInAsAdmin(page);
        await expect(page.getByRole('banner').getByRole('button', { name: 'Sign out' })).toBeVisible();

        const menu = page.getByRole('button', { name: 'Menu' });
        await expect(menu).toHaveAttribute('aria-expanded', 'false');
        await menu.click();
        const drawer = page.getByRole('navigation', { name: 'Back office' });
        await expect(drawer.getByRole('link', { name: 'Staff accounts' })).toBeVisible();
        await expect(page.locator('#office-nav').getByRole('button', { name: 'Sign out' })).toBeVisible();
        await expectAccessible();

        await page.keyboard.press('Escape');
        await expect(menu).toBeFocused();
        await expect(menu).toHaveAttribute('aria-expanded', 'false');

        await menu.click();
        await page.locator('#office-nav').getByRole('button', { name: 'Sign out' }).click();
        await expect(page.getByRole('heading', { level: 1, name: 'Sign in' })).toBeVisible();
      },
    );

    test('the staff list becomes a card list', { tag: ['@a11y'] }, async ({ page, expectAccessible }) => {
      await signInAsAdmin(page);
      await page.goto('/office/staff');
      await expect(page.getByRole('list', { name: 'Staff accounts' })).toBeVisible();
      await expect(page.getByRole('table')).toHaveCount(0);
      await expectAccessible();
    });
  });
});
