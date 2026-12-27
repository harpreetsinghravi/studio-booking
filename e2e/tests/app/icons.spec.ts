import { readFileSync } from 'node:fs';
import type { Response } from '@playwright/test';
import { expect, test } from '../../fixtures';

// The icon font holds only the icons in use (OI-H2): each must still be drawn as one glyph, in a real browser.
// Read by the test, not on loading: the picture run loads every spec in a container that has only this folder.
const iconsInUse = (): string[] =>
  (
    JSON.parse(readFileSync(new URL('../../../frontend/src/styles/icons/icons.json', import.meta.url), 'utf8')) as {
      icons: string[];
    }
  ).icons;

test.describe('icon font', () => {
  test.beforeEach(async ({ page }) => {
    await page.route('**/api/v1/**', (route) =>
      route.fulfill({ status: 401, json: { type: 'about:blank', title: 'No', status: 401 } }),
    );
  });

  test('every icon is one glyph, outlined and filled, from a small font of our own', async ({ page }) => {
    const fonts: Response[] = [];
    page.on('response', (response) => {
      if (response.url().includes('material-symbols')) fonts.push(response);
    });
    await page.goto('/sign-in');
    await expect(page.locator('mat-icon').first()).toBeVisible();

    const widths = await page.evaluate(async (names) => {
      const probe = document.createElement('span');
      probe.className = 'material-symbols-outlined';
      document.body.append(probe);
      await document.fonts.load('24px "Material Symbols Outlined"');
      const found = names.flatMap((name) =>
        [0, 1].map((fill) => {
          probe.style.fontVariationSettings = `'FILL' ${fill}`;
          probe.textContent = name;
          return { name, fill, width: probe.getBoundingClientRect().width };
        }),
      );
      probe.remove();
      return found;
    }, iconsInUse());

    // A ligature the font doesn't have shows as its letters, several glyphs wide.
    expect(widths.filter(({ width }) => Math.abs(width - 24) > 0.5)).toEqual([]);
    await expect.poll(() => fonts.length).toBe(1);
    expect(fonts[0].url()).toContain('material-symbols-subset');
    expect((await fonts[0].body()).length).toBeLessThan(30_000);
  });

  test('while the font is on its way, an icon keeps its box and its name is not spelled out', async ({ page }) => {
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    await page.route(/material-symbols.*\.woff2/, async (route) => {
      await held;
      await route.continue();
    });
    await page.goto('/sign-in', { waitUntil: 'domcontentloaded' });
    const toggle = page.getByRole('button', { name: 'Show password' });
    await expect(toggle).toBeAttached();
    // What a screen reader is given: the button's name, without the icon's.
    await expect(toggle).toHaveAccessibleName('Show password');
    await expect(toggle.locator('mat-icon')).toHaveAttribute('aria-hidden', 'true');
    const box = await toggle.locator('mat-icon').boundingBox();
    expect([box?.width, box?.height]).toEqual([24, 24]);
    const display = await page.evaluate(() =>
      [...document.fonts].filter((face) => face.family.includes('Material Symbols')).map((face) => face.display),
    );
    expect(display).toEqual(['block']);
    release();
  });
});
