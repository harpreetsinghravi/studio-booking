import { ADMIN_STATE, expect, test } from '../../fixtures';

test.use({ storageState: ADMIN_STATE });

test('unknown pages show "Page not found"', { tag: ['@a11y'] }, async ({ page, expectAccessible }) => {
  await page.goto('/no-such-page');
  await expect(page.getByRole('heading', { level: 1 })).toContainText(/not found/i);
  await expectAccessible();
});

test('skip link moves focus to the main content', async ({ page }) => {
  await page.goto('/home');
  await expect(page.getByRole('heading', { level: 1, name: 'Home' })).toBeVisible();
  await page.keyboard.press('Tab');
  const skip = page.getByRole('link', { name: /skip to main content/i });
  await expect(skip).toBeFocused();
  await skip.press('Enter');
  await expect(page).toHaveURL(/#main-content$/);
});
