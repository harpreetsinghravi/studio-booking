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

  test.describe('signed in', () => {
    test.use({ storageState: ADMIN_STATE });

    test('back-office overview', async ({ page }) => {
      await page.goto('/office');
      await expect(page.getByRole('heading', { level: 1, name: 'Overview' })).toBeVisible();
      await page.mouse.move(-1, -1);
      await expect(page).toHaveScreenshot('office-overview.png', { fullPage: true });
    });
  });
});
