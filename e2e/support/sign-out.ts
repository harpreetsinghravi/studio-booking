import type { Page } from '@playwright/test';

/** Signs out from the public shell, where the button is in the menu on a phone and under the name otherwise. */
export async function signOutFromHeader(page: Page, name: string): Promise<void> {
  const header = page.getByRole('banner');
  const menu = header.getByRole('button', { name: 'Menu', exact: true });
  if (await menu.isVisible()) {
    await menu.click();
    await header.getByRole('button', { name: 'Sign out' }).click();
  } else {
    await header.getByRole('button', { name }).click();
    await page.getByRole('menuitem', { name: 'Sign out' }).click();
  }
}
