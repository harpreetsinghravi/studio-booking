import type { Page } from '@playwright/test';
import { expect, test } from '../../fixtures';

// What a half-filled class form survives. The session and the answers are stubbed, so no data is needed.
const mira = { id: 'u1', name: 'Mira Chen', email: 'mira@example.com', role: 'TEACHER', status: 'ACTIVE' };

/** A signed-in teacher on the form, whose session the server can be told to end. */
async function openForm(page: Page): Promise<{ endSession: () => void }> {
  let signedIn = true;
  const refused = {
    status: 401,
    contentType: 'application/problem+json',
    body: '{"status":401,"title":"x","type":"x"}',
  };
  await page.route('**/api/v1/auth/me', (route) => route.fulfill(signedIn ? { json: mira } : refused));
  await page.route('**/api/v1/auth/login', async (route) => {
    signedIn = true;
    await route.fulfill({ json: mira });
  });
  await page.route('**/api/v1/staff/teachers', (route) =>
    route.fulfill({ json: { content: [{ id: 'u1', name: 'Mira Chen', role: 'TEACHER' }] } }),
  );
  await page.route('**/api/v1/staff/classes', (route) => route.fulfill(refused));
  await page.goto('/office/classes/new');
  await expect(page.getByRole('option', { name: 'Mira Chen' })).toBeAttached();
  return { endSession: () => (signedIn = false) };
}

async function fill(page: Page): Promise<void> {
  await page.getByLabel('Title').fill('Pinch pots');
  await page.getByLabel('Description').fill('A small bowl from a ball of clay.');
  await page.getByLabel('Teacher').selectOption('u1');
  await page.getByLabel('Date', { exact: true }).fill('2030-01-15');
  await page.getByLabel('Start time (New York)').fill('18:30');
  await page.getByLabel('Length').selectOption('120');
}

test.describe('the class form keeps what was entered', () => {
  test.use({ expectedHttpErrors: [401] });

  test('across a sign-in after the session ended', { tag: ['@US-08'] }, async ({ page }) => {
    const { endSession } = await openForm(page);
    await fill(page);
    endSession();
    await page.getByRole('button', { name: 'Create class' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'You’ve been signed out' })).toBeVisible();

    await page.getByRole('main').getByRole('link', { name: 'Sign in' }).click();
    await page.getByLabel('Email').fill(mira.email);
    await page.getByLabel('Password', { exact: true }).fill('any words will do');
    await page.getByRole('button', { name: 'Sign in' }).click();

    await expect(page.getByRole('heading', { level: 1, name: 'Create a class' })).toBeVisible();
    await expect(page.getByLabel('Title')).toHaveValue('Pinch pots');
    await expect(page.getByLabel('Teacher')).toHaveValue('u1');
    await expect(page.getByLabel('Date', { exact: true })).toHaveValue('2030-01-15');
    await expect(page.getByLabel('Length')).toHaveValue('120');
  });

  test.describe('and what of it was already sent', () => {
    test.use({ expectedHttpErrors: [401, 503] });

    test('so a class is not created twice', { tag: ['@US-08'] }, async ({ page }) => {
      const { endSession } = await openForm(page);
      let sent = 0;
      let listed = false;
      let signedOut = false;
      await page.route('**/api/v1/staff/classes', (route) => {
        sent++;
        const status = signedOut ? 401 : 503;
        return route.fulfill({ status, contentType: 'application/problem+json', body: `{"status":${status}}` });
      });
      await page.route(/\/api\/v1\/classes(\?|$)/, (route) => {
        const found = {
          id: 'c9',
          title: 'Pinch pots',
          startLocal: '2030-01-15T18:30',
          teacherName: 'Mira Chen',
          durationMinutes: 120,
          capacity: 8,
        };
        return route.fulfill({ json: { content: listed ? [found] : [], page: { totalPages: 1 } } });
      });
      const create = page.getByRole('button', { name: 'Create class' });
      await fill(page);
      await create.click();
      await expect(page.getByRole('alert')).toContainText('We couldn’t confirm whether the class was saved.');

      // The session ends, and the next press finds that out.
      endSession();
      signedOut = true;
      await create.click();
      await page.getByRole('main').getByRole('link', { name: 'Sign in' }).click();
      await page.getByLabel('Email').fill(mira.email);
      await page.getByLabel('Password', { exact: true }).fill('any words will do');
      await page.getByRole('button', { name: 'Sign in' }).click();
      await expect(page.getByLabel('Title')).toHaveValue('Pinch pots');

      // The first request turns out to have been saved: it is found, and nothing more is sent.
      signedOut = false;
      listed = true;
      const before = sent;
      await create.click();
      await expect(page.getByRole('link', { name: 'See that class (opens in a new tab)' })).toBeVisible();
      expect(sent).toBe(before);
    });
  });

  test('when Sign out is pressed, unless the person agrees to lose it', { tag: ['@US-08'] }, async ({ page }) => {
    await openForm(page);
    await page.getByLabel('Title').fill('Pinch pots');
    await page.getByRole('banner').getByRole('button', { name: 'Sign out' }).click();
    const dialog = page.getByRole('dialog', { name: 'Leave without saving?' });
    await expect(dialog).toContainText('What you’ve entered for Pinch pots will be lost.');
    await dialog.getByRole('button', { name: 'Keep editing' }).click();
    await expect(page.getByLabel('Title')).toHaveValue('Pinch pots');
  });
});
