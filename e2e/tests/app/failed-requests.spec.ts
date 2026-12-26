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

const teacher = {
  id: 'u2',
  email: 'mira@example.com',
  name: 'Mira Chen',
  role: 'TEACHER',
  status: 'ACTIVE',
  createdAt: '2026-12-01T10:00:00Z',
  version: 0,
};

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
            content: [{ ...admin, createdAt: '2026-12-01T10:00:00Z', version: 0 }, teacher],
            page: { size: 50, number: 0, totalElements: 2, totalPages: 1 },
          }),
        );
      case 'GET /admin/staff-accounts/u2':
        return route.fulfill({ ...json(teacher), headers: { ETag: '"0"' } });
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
      await expect(dialog.getByRole('alert')).toContainText(
        'We couldn’t confirm whether the invitation to mira@example.com was sent.',
      );
    }
  });

  test('forgot password: pressing the button again sends the request again', async ({ page, expectAccessible }) => {
    const attempts = await stubApi(page, 'POST /auth/password-resets');
    await page.goto('/forgot-password');
    await page.getByLabel('Email address').fill('mira@example.com');

    for (const expected of [1, 2]) {
      await page.getByRole('button', { name: 'Send the link' }).click();
      await expect.poll(attempts).toBe(expected);
      await expect(page.getByRole('alert')).toContainText('We couldn’t send the link. Try again in a moment.');
    }
    await expectAccessible();
  });

  test('deactivate: a lost answer is not said to have changed nothing, once, and can be retried', async ({ page }) => {
    const attempts = await stubApi(page, 'POST /admin/staff-accounts/u2/deactivate', admin);
    await page.goto('/office/staff');
    await page.getByRole('button', { name: 'Deactivate Mira Chen' }).click();
    const dialog = page.getByRole('dialog', { name: 'Deactivate Mira Chen?' });

    for (const expected of [1, 2]) {
      await dialog.getByRole('button', { name: 'Deactivate Mira Chen' }).click();
      await expect.poll(attempts).toBe(expected);
      await expect(dialog.getByRole('alert')).toContainText('We couldn’t confirm whether Mira Chen was deactivated.');
      await expect(dialog.getByRole('alert')).not.toContainText('Nothing changed');
    }
    await expect(page.locator('mat-snack-bar-container')).toHaveCount(0);
  });

  test('change role: a failed read of the account has its own retry', async ({ page, expectAccessible }) => {
    const attempts = await stubApi(page, 'GET /admin/staff-accounts/u2', admin);
    await page.goto('/office/staff');
    await page.getByRole('button', { name: 'Change role for Mira Chen' }).click();
    const dialog = page.getByRole('dialog', { name: 'Change role for Mira Chen' });
    await expect(dialog.getByRole('alert')).toContainText('We couldn’t load this account');
    await expect(dialog.getByRole('button', { name: 'Save role' })).toBeDisabled();
    await expectAccessible();

    await dialog.getByRole('button', { name: 'Try again' }).click();
    await expect.poll(attempts).toBe(2);
  });

  async function choosePassword(page: Page): Promise<void> {
    await page.getByLabel('New password').fill('a long enough passphrase');
    await page.getByLabel('Confirm password').fill('a long enough passphrase');
    await page.getByRole('button', { name: 'Set password' }).click();
  }

  test('set password: a lost answer after the save is not reported as "nothing changed" (E-01)', async ({
    page,
    expectAccessible,
  }) => {
    const attempts = await stubApi(page, 'POST /auth/password-sets');
    await page.route('**/api/v1/auth/link-checks', (route) =>
      route.fulfill(json({ state: attempts() ? 'USED' : 'VALID', purpose: 'RESET_PASSWORD' })),
    );
    await page.goto(`/set-password#token=${'a'.repeat(43)}`);
    await choosePassword(page);

    const heading = page.getByRole('heading', { level: 1, name: 'Your password may already be changed' });
    await expect(heading).toBeFocused();
    await expect(page.getByRole('main')).not.toContainText('Nothing was changed');
    await expect(page.getByRole('main').getByRole('link', { name: 'Sign in' })).toBeVisible();
    await expect(page.locator('mat-snack-bar-container')).toHaveCount(0);
    await expectAccessible();
  });

  test.describe('set password: a retry after a lost answer', () => {
    test.use({ expectedHttpErrors: [422, 503] });

    test('says the password may be changed, not that the link is dead (E-01)', async ({ page }) => {
      let saves = 0;
      await stubApi(page, 'none');
      await page.route('**/api/v1/auth/password-sets', (route) =>
        ++saves === 1
          ? failure(route)
          : route.fulfill(json({ type: 'https://example.test/problems/link-used', title: 'x', status: 422 }, 422)),
      );
      // The page cannot check the link either, the first time round.
      await page.route('**/api/v1/auth/link-checks', (route) =>
        saves ? failure(route) : route.fulfill(json({ state: 'VALID', purpose: 'RESET_PASSWORD' })),
      );
      await page.goto(`/set-password#token=${'a'.repeat(43)}`);
      await choosePassword(page);
      await expect(page.getByRole('alert')).toContainText('We couldn’t confirm whether your password was saved.');

      await page.getByRole('button', { name: 'Set password' }).click();
      await expect(page.getByRole('heading', { level: 1, name: 'Your password may already be changed' })).toBeFocused();
    });
  });

  test('invite: a lost answer after the save closes with the confirmation (E-03)', async ({ page }) => {
    const attempts = await stubApi(page, 'POST /admin/staff-accounts', admin);
    await page.route('**/api/v1/admin/staff-accounts?*', (route) => {
      const invited = { ...teacher, id: 'u3', name: 'Jo Park', email: 'jo@example.com', status: 'INVITED' };
      return route.fulfill(
        json({
          content: attempts() ? [invited] : [],
          page: { size: 50, number: 0, totalElements: attempts(), totalPages: 1 },
        }),
      );
    });
    await page.goto('/office/staff');
    await page.getByRole('button', { name: 'Invite a staff member' }).first().click();
    const dialog = page.getByRole('dialog', { name: 'Invite a staff member' });
    await dialog.getByLabel('Name').fill('Jo Park');
    await dialog.getByLabel('Email address').fill('jo@example.com');
    await dialog.getByRole('button', { name: 'Send invitation' }).click();

    await expect(dialog).toBeHidden();
    await expect(page.getByText('jo@example.com already has an invitation.')).toBeVisible();
    await expect(page.getByText('Invitation sent')).toHaveCount(0);
    expect(attempts()).toBe(1);
  });

  test('a link that cannot be checked: one message, and focus stays on the page (A-01, A-02)', async ({
    page,
    expectAccessible,
  }) => {
    const attempts = await stubApi(page, 'POST /auth/link-checks');
    await page.setViewportSize({ width: 320, height: 640 });
    await page.goto(`/set-password#token=${'a'.repeat(43)}`);
    await page.evaluate(() => (document.documentElement.style.fontSize = '200%'));
    const heading = page.getByRole('heading', { level: 1, name: 'We couldn’t check your link' });
    await expect(heading).toBeVisible();

    await page.getByRole('button', { name: 'Try again' }).press('Enter');
    await expect.poll(attempts).toBe(2);
    await expect(heading).toBeFocused();
    await expect(page.locator('mat-snack-bar-container')).toHaveCount(0);
    await expectAccessible();
  });

  // A-03: a busy button is aria-disabled, not disabled, so it keeps focus; a second press sends nothing.
  for (const form of [
    { path: '/forgot-password', call: 'password-resets', button: 'Send the link', busy: 'Sending…' },
    { path: `/set-password#token=${'a'.repeat(43)}`, call: 'password-sets', button: 'Set password', busy: 'Saving…' },
    { path: '/sign-in', call: 'login', button: 'Sign in', busy: 'Signing in…' },
  ]) {
    test(`focus stays on "${form.button}" while it is sending (A-03)`, async ({ page }) => {
      await stubApi(page, 'none');
      let sent = 0;
      let release = (): void => undefined;
      const held = new Promise<void>((resolve) => (release = resolve));
      await page.route(`**/api/v1/auth/${form.call}`, async (route) => {
        sent++;
        await held;
        await failure(route);
      });
      await page.goto(form.path);
      await expect(page.getByRole('button', { name: form.button, exact: true })).toBeVisible();
      for (const label of ['Email address', 'New password', 'Confirm password', 'Password']) {
        const field = page.getByLabel(label, { exact: true });
        if (await field.count()) {
          await field.fill(label === 'Email address' ? 'mira@example.com' : 'a long enough passphrase');
        }
      }
      await page.getByRole('button', { name: form.button, exact: true }).press('Enter');

      const busy = page.getByRole('button', { name: form.busy });
      await expect(busy).toBeFocused();
      await expect(busy).toBeDisabled(); // to assistive technology, through aria-disabled
      await expect.poll(() => sent).toBe(1); // the button is busy before the request reaches the network
      await page.keyboard.press('Enter');
      release();
      await expect(page.getByRole('alert').first()).toBeVisible();
      expect(sent).toBe(1);
    });
  }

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

// The deactivate dialog too: both actions reachable in a short window.
test('deactivate dialog actions are reachable at 320x256', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 256 });
  await stubApi(page, 'none', admin);
  await page.goto('/office/staff');
  await page.getByRole('button', { name: 'Deactivate Mira Chen' }).click();
  const dialog = page.getByRole('dialog', { name: 'Deactivate Mira Chen?' });
  await expect(dialog).toBeVisible();
  await page.mouse.move(160, 128);
  await page.mouse.wheel(0, 5000);
  for (const name of ['Keep account', 'Deactivate Mira Chen']) {
    await expect(dialog.getByRole('button', { name })).toBeInViewport({ ratio: 1 });
  }
});

// Q2-N01: every action of a dialog can be reached by scrolling, whatever the window height or text size.
for (const { width, height, text } of [
  { width: 320, height: 256, text: '100%' },
  { width: 320, height: 640, text: '200%' },
  { width: 1280, height: 400, text: '100%' },
]) {
  test(`invite dialog actions are reachable at ${width}x${height}, ${text} text`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await stubApi(page, 'none', admin);
    await page.goto('/office/staff');
    await page.evaluate((size) => (document.documentElement.style.fontSize = size), text);
    await page.getByRole('button', { name: 'Invite a staff member' }).first().click();
    const dialog = page.getByRole('dialog', { name: 'Invite a staff member' });
    await expect(dialog).toBeVisible();

    // Scroll as a person does (the wheel does not move content that is merely clipped).
    await page.mouse.move(width / 2, height / 2);
    await page.mouse.wheel(0, 5000);

    for (const name of ['Cancel', 'Send invitation']) {
      const button = dialog.getByRole('button', { name });
      await expect(button).toBeInViewport({ ratio: 1 });
      // The label stays inside the button's fill, also when it wraps.
      // (Boxes, not scrollHeight: Material's invisible 48px touch target overflows the button by design.)
      const spill = await button.evaluate((element) => {
        const fill = element.getBoundingClientRect();
        const label = element.querySelector('.mdc-button__label')!.getBoundingClientRect();
        return Math.max(fill.top - label.top, label.bottom - fill.bottom);
      });
      expect(spill).toBeLessThanOrEqual(0);
    }
  });
}
