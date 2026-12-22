import type { Page, Route } from '@playwright/test';
import { expect, test } from '../../fixtures';

// What the browser does when a request fails. Every API call is stubbed: a real server cannot be made to fail on
// cue, and no server state may change. (Review 0a round 1: QA F-02 and F-03.)

const json = (body: unknown, status = 200) => ({
  status,
  contentType: status < 400 ? 'application/json' : 'application/problem+json',
  body: JSON.stringify(body),
});
const failure = (route: Route) => route.fulfill(json({ type: 'about:blank', title: 'Unavailable', status: 503 }, 503));

const admin = { id: 'u1', email: 'owner@example.com', name: 'Olu Adeyemi', role: 'ADMIN', status: 'ACTIVE' };

/** Stubs the shell's calls; returns how often `failing` (which always answers 503) was requested. */
async function stubApi(page: Page, failing: string, user: typeof admin | null = null): Promise<() => number> {
  let attempts = 0;
  await page.route('**/api/v1/**', (route) => {
    const request = route.request();
    const call = `${request.method()} ${new URL(request.url()).pathname.replace('/api/v1', '')}`;
    if (call === failing) {
      attempts++;
      return failure(route);
    }
    switch (call) {
      case 'GET /auth/csrf':
        return route.fulfill({ status: 204 });
      case 'GET /auth/me':
        return route.fulfill(user ? json(user) : json({ type: 'about:blank', title: 'No', status: 401 }, 401));
      case 'GET /studio':
        return route.fulfill(
          json({
            name: 'Fig Street Pottery',
            addressLines: ['41 Fig Street'],
            phone: '(212) 555-0147',
            email: 'hello@example.com',
            timeZone: 'America/New_York',
          }),
        );
      case 'GET /admin/staff-accounts':
        return route.fulfill(
          json({
            content: [{ ...admin, createdAt: '2026-12-01T10:00:00Z', version: 0 }],
            page: { size: 50, number: 0, totalElements: 1, totalPages: 1 },
          }),
        );
      case 'POST /auth/link-checks':
        return route.fulfill(json({ state: 'VALID', purpose: 'SET_PASSWORD' }));
      default:
        return route.fulfill(json({ type: 'about:blank', title: 'Not found', status: 404 }, 404));
    }
  });
  return () => attempts;
}

test.describe('failed requests', () => {
  test.use({ expectedHttpErrors: [503] });

  test('sign-in: pressing the button again sends the request again (F-02)', async ({ page }) => {
    const attempts = await stubApi(page, 'POST /auth/login');
    await page.goto('/sign-in');
    await page.getByLabel('Email address').fill('owner@example.com');
    await page.getByLabel('Password', { exact: true }).fill('any password');

    for (const expected of [1, 2]) {
      await page.getByRole('button', { name: 'Sign in', exact: true }).click();
      await expect.poll(attempts).toBe(expected);
      await expect(page.getByRole('alert')).toContainText('We couldn’t sign you in right now.');
    }
  });

  test('the busy announcement is never visible and is cleared afterwards (D2-N1)', async ({ page }) => {
    const attempts = await stubApi(page, 'POST /auth/login');
    await page.goto('/sign-in');
    await page.getByLabel('Email address').fill('owner@example.com');
    await page.getByLabel('Password', { exact: true }).fill('any password');
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await expect.poll(attempts).toBe(1);

    const live = page.locator('.cdk-live-announcer-element');
    await expect(live).toBeAttached();
    const box = await live.boundingBox();
    expect(Math.max(box?.width ?? 0, box?.height ?? 0)).toBeLessThanOrEqual(1);
    await expect(live).toBeEmpty();
  });

  test('set password: pressing the button again sends the request again (F-02)', async ({ page }) => {
    const attempts = await stubApi(page, 'POST /auth/password-sets');
    await page.goto(`/set-password#token=${'a'.repeat(43)}`);
    await page.getByLabel('New password').fill('a long enough passphrase');
    await page.getByLabel('Confirm password').fill('a long enough passphrase');

    for (const expected of [1, 2]) {
      await page.getByRole('button', { name: 'Set password' }).click();
      await expect.poll(attempts).toBe(expected);
      await expect(page.getByRole('alert').filter({ hasText: 'There is a problem' })).toContainText(
        'We couldn’t save your password.',
      );
    }
  });

  test('invite: pressing the button again sends the request again (F-02)', async ({ page }) => {
    const attempts = await stubApi(page, 'POST /admin/staff-accounts', admin);
    await page.goto('/office/staff');
    await page.getByRole('button', { name: 'Invite a staff member' }).first().click();
    const dialog = page.getByRole('dialog', { name: 'Invite a staff member' });
    await dialog.getByLabel('Name').fill('Mira Chen');
    await dialog.getByLabel('Email address').fill('mira@example.com');

    for (const expected of [1, 2]) {
      await dialog.getByRole('button', { name: 'Send invitation' }).click();
      await expect.poll(attempts).toBe(expected);
      await expect(dialog.getByRole('alert')).toContainText('We couldn’t send the invitation.');
    }
  });

  test('failed sign-out says so and leaves the person signed in (F-03)', async ({ page, expectAccessible }) => {
    const attempts = await stubApi(page, 'POST /auth/logout', admin);
    await page.goto('/office/staff');
    await expect(page.getByRole('table')).toBeVisible();

    await page.getByRole('banner').getByRole('button', { name: 'Sign out' }).click();

    await expect(page.getByText('We couldn’t sign you out. You’re still signed in. Try again.')).toBeVisible();
    expect(attempts()).toBe(1);
    await expect(page).toHaveURL(/\/office\/staff$/);
    await expect(page.getByRole('banner').getByText('Olu Adeyemi, Admin')).toBeVisible();
    await expect(
      page.getByRole('navigation', { name: 'Back office' }).getByRole('link', { name: 'Staff accounts' }),
    ).toBeVisible();
    await expectAccessible();
  });
});
