import { expect, type Locator, type Page } from '@playwright/test';

/** No sideways scrolling at 320px wide, also in a short window, with 200% text (WCAG 1.4.4, 1.4.10). */
export async function expectNoSidewaysScroll(page: Page, state: string): Promise<void> {
  const size = page.viewportSize();
  for (const height of [640, 256]) {
    await page.setViewportSize({ width: 320, height });
    await page.evaluate(() => (document.documentElement.style.fontSize = '200%'));
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow, `${state} at 320x${height}`).toBeLessThanOrEqual(0);
  }
  await page.evaluate(() => (document.documentElement.style.fontSize = ''));
  if (size) await page.setViewportSize(size);
}

/**
 * At 320px with 200% text, after an action: what was said starts in the window, and so does whatever has focus
 * (WCAG 2.4.7, 1.4.10). Call with the viewport and text size already set.
 */
export async function expectInWindow(page: Page, locator: Locator): Promise<void> {
  await expect(locator).toBeInViewport();
  await expect(page.locator(':focus')).toBeInViewport();
}
