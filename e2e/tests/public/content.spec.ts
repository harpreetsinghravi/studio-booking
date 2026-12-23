import { expect, isHandset, test } from '../../fixtures';

const LEGAL = [
  ['/privacy', 'Privacy notice'],
  ['/terms', 'Terms of booking'],
  ['/accessibility', 'Accessibility statement'],
] as const;
const PAGES = [...LEGAL, ['/booking-rules', 'Booking rules'], ['/visit', 'Visit']] as const;

test(
  'the footer of every public page leads to the three legal pages',
  { tag: ['@US-07', '@AC-07.1', '@smoke', '@a11y'] },
  async ({ page }) => {
    for (const from of ['/', '/sign-in', '/forgot-password', '/visit', '/no-such-page']) {
      await page.goto(from);
      const footer = page.getByRole('contentinfo');
      for (const [path, name] of LEGAL) {
        await expect(footer.getByRole('link', { name }), `${name} from ${from}`).toHaveAttribute('href', path);
      }
    }
    for (const [, name] of LEGAL) {
      await page.getByRole('contentinfo').getByRole('link', { name }).click();
      await expect(page.getByRole('heading', { level: 1, name })).toBeFocused();
    }
  },
);

for (const [path, name] of PAGES) {
  test(`${name} shows its own page`, { tag: ['@US-07', '@a11y'] }, async ({ page, expectAccessible }) => {
    await page.goto(path);
    await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
    await expect(page).toHaveTitle(`${name} | Fig Street Pottery`);
    await expect(page.getByRole('contentinfo')).toContainText('Fig Street Pottery');
    await expectAccessible();
  });
}

test('each legal page says it is a draft awaiting legal review', { tag: ['@US-07', '@AC-07.2'] }, async ({ page }) => {
  for (const [path] of LEGAL) {
    await page.goto(path);
    await expect(page.getByRole('main').getByText('This text is a draft awaiting legal review.')).toBeVisible();
  }
});

test('the header leads to the booking rules and the visit page', { tag: ['@US-07'] }, async ({ page }) => {
  await page.goto('/');
  for (const name of ['Booking rules', 'Visit']) {
    if (isHandset(page)) await page.getByRole('button', { name: 'Menu' }).click();
    const link = page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name });
    await link.click();
    await expect(page.getByRole('heading', { level: 1, name })).toBeFocused();
  }
});

test(
  '“On this page” moves to the section, from a list behind a button on handsets',
  { tag: ['@a11y'] },
  async ({ page, expectAccessible }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/privacy');
    const toggle = page.getByRole('button', { name: 'On this page' });
    const link = page.getByRole('navigation', { name: 'On this page' }).getByRole('link', { name: 'Cookies' });
    await expect(link).toBeHidden();
    await toggle.click();
    await expectAccessible();
    await link.click();
    await expect(page.getByRole('heading', { level: 2, name: 'Cookies' })).toBeFocused();
    await expect(page.getByRole('heading', { level: 2, name: 'Cookies' })).toBeInViewport();
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect(page).toHaveURL(/\/privacy$/);
  },
);

test('the content pages fit at 320px with 200% text', { tag: ['@a11y'] }, async ({ page }) => {
  for (const [width, height] of [
    [320, 640],
    [320, 256],
  ]) {
    await page.setViewportSize({ width, height });
    for (const [path, name] of PAGES) {
      await page.goto(path);
      await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
      await page.evaluate(() => (document.documentElement.style.fontSize = '200%'));
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(overflow, `${path} at ${width}x${height}`).toBeLessThanOrEqual(0);
    }
  }
});

test('printing leaves out the header, the footer and the contents list', async ({ page }) => {
  await page.goto('/terms');
  await expect(page.getByRole('contentinfo')).toContainText('Fig Street Pottery');
  await page.emulateMedia({ media: 'print' });
  await expect(page.getByRole('banner')).toBeHidden();
  await expect(page.getByRole('contentinfo')).toBeHidden();
  await expect(page.getByRole('navigation', { name: 'On this page' })).toBeHidden();
  await expect(page.getByRole('heading', { level: 1, name: 'Terms of booking' })).toBeVisible();
});
