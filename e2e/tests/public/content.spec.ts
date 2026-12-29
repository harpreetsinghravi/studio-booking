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

test.describe('US-40 what the legal pages say', () => {
  test(
    'the privacy notice has every section and its effective date',
    { tag: ['@US-40', '@AC-40.1', '@a11y'] },
    async ({ page, expectAccessible }) => {
      await page.goto('/privacy');
      const main = page.getByRole('main');
      for (const name of [
        'Who we are and how to contact us',
        'What we collect, and why',
        'How long we keep it',
        'Who receives it',
        'No selling, sharing or tracking',
        'Cookies',
        'Your rights and how to use them',
        'Do Not Track',
        'Changes to this notice',
        'Adults only',
      ]) {
        await expect(main.getByRole('heading', { level: 2, name })).toBeVisible();
      }
      await expect(main).toContainText('Effective date:');
      await expectAccessible();
    },
  );

  test(
    'gives each retention period, and says when they are applied',
    { tag: ['@US-40', '@AC-40.2'] },
    async ({ page }) => {
      await page.goto('/privacy');
      const main = page.getByRole('main');
      for (const text of [
        '24 months after the class, then anonymized',
        'customer sign-ups for which no password was ever chosen: deleted 7 days after the latest sign-up',
        'customer accounts: deleted after about 24 months without a sign-in or booking, after an email that warns you 30 days before',
        'Unused accounts over the day’s limit follow on the next days.',
        'email records: 30 days',
        'The job doesn’t delete server logs or backups',
        'only the newest 14 are kept, however old they are',
        'once a day, at 3:00 AM New York time',
      ]) {
        await expect(main).toContainText(text);
      }
    },
  );

  test('the terms of booking give every rule', { tag: ['@US-40', '@AC-40.3'] }, async ({ page }) => {
    await page.goto('/terms');
    const main = page.getByRole('main');
    for (const text of [
      'Booking online costs nothing',
      'paid at the studio',
      'one seat in a class',
      'until 24 hours before the class starts',
      'until Fri 15 Jan 2027 at 10:00 AM EST',
      'phoning the studio',
      'no fee for a late cancellation',
      'closes 2 hours before',
      'If the studio cancels',
      'no separate cooling-off period',
    ]) {
      await expect(main).toContainText(text);
    }
    await expect(main).not.toContainText(/void where prohibited/i);
  });

  test(
    'the accessibility statement names the standard, the last check, the limits and who to tell',
    { tag: ['@US-40', '@AC-40.4'] },
    async ({ page }) => {
      await page.goto('/accessibility');
      const main = page.getByRole('main');
      for (const text of [
        'WCAG) 2.2, level AA',
        'Last checked on',
        'Known limitations',
        'hello@example.com',
        '(212) 555-0147',
        'We reply within 5 business days',
      ]) {
        await expect(main).toContainText(text);
      }
    },
  );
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
