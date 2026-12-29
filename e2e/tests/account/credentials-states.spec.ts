import type { Page } from '@playwright/test';
import { ACCOUNT_PATH, PASSWORD, profileOf, stubAccount } from '../../support/account-stubs';
import { ANA, BEN, CLASS_PATH, NOW, classDetails, problem } from '../../support/booking-stubs';
import {
  CONFIRM_PATH,
  MIRA,
  OLU,
  PROFILE_PATH,
  TOKEN,
  confirmed,
  linkState,
  stubLink,
} from '../../support/credential-stubs';
import { expectNoSidewaysScroll, expectReadable } from '../../support/layout';
import { signOutFromHeader } from '../../support/sign-out';
import { expect, test } from '../../fixtures';

// US-34 and US-35 (SCR-05, SCR-09, SCR-16) and OI-Q15, in the states a real server can't be brought into from a browser.
// All @smoke: the mobile project runs them too.

test.beforeEach(({ page }) => page.clock.setFixedTime(NOW));

const NEW_EMAIL = 'ana.ruiz@example.com';
const NEW_PASSWORD = 'speckled stoneware bowl 23';

const heading = (page: Page) => page.getByRole('heading', { level: 1 });
const main = (page: Page) => page.getByRole('main');
const newEmail = (page: Page) => page.getByLabel('New email');
const sendLink = (page: Page) => page.getByRole('button', { name: 'Send confirmation link' });
const current = (page: Page) => page.getByLabel('Current password', { exact: true });
const next = (page: Page) => page.getByLabel('New password', { exact: true });
const again = (page: Page) => page.getByLabel('Confirm new password');
const changeButton = (page: Page) => page.getByRole('button', { name: 'Change password' });
const confirmButton = (page: Page) => page.getByRole('button', { name: 'Confirm this address' });

async function openAccount(page: Page): Promise<void> {
  await page.goto(ACCOUNT_PATH);
  await expect(page.getByLabel('Name', { exact: true })).toHaveValue('Ana Ruiz');
}

async function changePassword(page: Page): Promise<void> {
  await current(page).fill(PASSWORD);
  await next(page).fill(NEW_PASSWORD);
  await again(page).fill(NEW_PASSWORD);
  await changeButton(page).click();
}

async function expectEmptied(page: Page): Promise<void> {
  for (const field of [current(page), next(page), again(page)]) await expect(field).toHaveValue('');
}

test.describe('email and password on My account', { tag: '@smoke' }, () => {
  test(
    'the sections, their links, and what a password manager needs',
    { tag: ['@US-34', '@US-35', '@a11y'] },
    async ({ page, expectAccessible }) => {
      await stubAccount(page);
      await openAccount(page);
      const links = page.getByRole('navigation', { name: 'On this page' }).getByRole('link');
      await expect(links).toHaveText(['Your details', 'Email', 'Password', 'Your data', 'Close your account']);
      await links.filter({ hasText: 'Password' }).click();
      await expect(page.getByRole('heading', { level: 2, name: 'Password' })).toBeFocused();
      await expect(page.locator('input[autocomplete="username"]')).toHaveValue('ana@example.com');
      await expect(current(page)).toHaveAttribute('autocomplete', 'current-password');
      await expect(next(page)).toHaveAttribute('autocomplete', 'new-password');
      await expect(again(page)).toHaveAttribute('autocomplete', 'new-password');
      await expectAccessible();
      await expectNoSidewaysScroll(page, 'My account');
      await page.setViewportSize({ width: 320, height: 640 });
      await page.evaluate(() => (document.documentElement.style.fontSize = '200%'));
      await expectReadable(sendLink(page));
      await expectReadable(changeButton(page));
      for (const link of await links.all()) await expectReadable(link);
    },
  );

  test('a link is sent: said, shown as waiting', { tag: ['@AC-34.1', '@a11y'] }, async ({ page, expectAccessible }) => {
    const stubs = await stubAccount(page);
    await openAccount(page);
    await newEmail(page).fill(NEW_EMAIL);
    await sendLink(page).click();
    await expect(page.getByRole('status').filter({ hasText: 'We’ve got your request.' })).toContainText(
      'You’ll keep signing in with ana@example.com until then.',
    );
    await expect(main(page)).toContainText(`A confirmation link for ${NEW_EMAIL} hasn’t been used yet.`);
    await expect(newEmail(page)).toHaveValue('');
    expect(stubs.sent).toEqual([
      { path: '/me/email-change', account: ANA.id, match: undefined, body: { newEmail: NEW_EMAIL } },
    ]);
    await expectAccessible();
  });

  test('typed while the link is on its way: kept', { tag: '@US-34' }, async ({ page }) => {
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    const stubs = await stubAccount(page);
    stubs.email = async (route) => {
      await held;
      await route.fulfill({ status: 202, body: '' });
    };
    await openAccount(page);
    await newEmail(page).fill(NEW_EMAIL);
    await sendLink(page).click();
    await newEmail(page).fill('second@example.com');
    release();
    await expect(page.getByRole('status').filter({ hasText: 'We’ve got your request.' })).toBeVisible();
    await expect(newEmail(page)).toHaveValue('second@example.com');
  });

  test.describe('refused', () => {
    test.use({ expectedHttpErrors: [409, 429, 503] });

    for (const [status, slug, said] of [
      [409, 'email-in-use', 'This email address is already in use'],
      [429, 'rate-limited', 'Too many requests, so no link was sent this time.'],
      [503, 'busy', 'The system is busy, so no link was sent.'],
    ] as const) {
      test(`a ${slug} address change`, { tag: ['@AC-34.3', '@a11y'] }, async ({ page, expectAccessible }) => {
        const stubs = await stubAccount(page);
        stubs.email = (route) => problem(route, status, slug);
        await openAccount(page);
        await newEmail(page).fill(NEW_EMAIL);
        await sendLink(page).click();
        await expect(page.getByRole('alert')).toContainText(said);
        await expect(page.getByRole('alert')).toBeFocused();
        await expect(newEmail(page)).toHaveValue(NEW_EMAIL);
        await expectAccessible();
      });
    }
  });

  test(
    'a lost answer about a link: not sure',
    { tag: ['@US-34', '@a11y'] },
    async ({ page, abort, expectAccessible }) => {
      const stubs = await stubAccount(page);
      stubs.email = (route) => abort(route);
      await openAccount(page);
      await newEmail(page).fill(NEW_EMAIL);
      await sendLink(page).click();
      const box = page.getByRole('group', { name: /We’re not sure the link was sent/ });
      await expect(box).toBeFocused();
      await expect(box).toContainText(`Check the inbox of ${NEW_EMAIL}`);
      await expect(main(page)).not.toContainText('Nothing was changed');
      await expect(newEmail(page)).toHaveValue(NEW_EMAIL);
      await expectAccessible();
    },
  );

  test(
    'the password is changed: fields emptied',
    { tag: ['@AC-35.1', '@a11y'] },
    async ({ page, expectAccessible }) => {
      const stubs = await stubAccount(page);
      stubs.profiles[ANA.id] = profileOf(ANA, { pendingEmail: NEW_EMAIL });
      stubs.password = (route) => {
        stubs.profiles[ANA.id] = profileOf(ANA, { version: 2 });
        return route.fulfill({ status: 204, body: '' });
      };
      await openAccount(page);
      await changePassword(page);
      await expect(page.getByRole('status').filter({ hasText: 'Password changed.' })).toContainText(
        'Your other sessions were signed out. Your email change was cancelled.',
      );
      await expectEmptied(page);
      await expect(main(page)).not.toContainText('hasn’t been used yet');
      await expectAccessible();
    },
  );

  test.describe('refused passwords', () => {
    test.use({ expectedHttpErrors: [400, 422, 503] });

    for (const [status, slug, said] of [
      [422, 'wrong-password', 'Your current password is incorrect'],
      [422, 'sign-in-locked', 'Too many tries. Your password hasn’t been changed.'],
      [503, 'busy', 'The system is busy, so your password hasn’t been changed.'],
    ] as const) {
      test(
        `${slug}: said, and the fields emptied`,
        { tag: ['@AC-35.2', '@a11y'] },
        async ({ page, expectAccessible }) => {
          const stubs = await stubAccount(page);
          stubs.password = (route) => problem(route, status, slug);
          await openAccount(page);
          await changePassword(page);
          await expect(page.getByRole('alert')).toContainText(said);
          await expect(page.getByRole('alert')).toBeFocused();
          await expectEmptied(page);
          await expectAccessible();
        },
      );
    }

    test('a common password is said under the new field', { tag: ['@US-35', '@a11y'] }, async ({ page }) => {
      const stubs = await stubAccount(page);
      stubs.password = (route) =>
        route.fulfill({
          status: 400,
          contentType: 'application/problem+json',
          json: {
            type: 'x/validation',
            title: 'x',
            status: 400,
            errors: [{ field: 'newPassword', code: 'common-password', message: 'x' }],
          },
        });
      await openAccount(page);
      await changePassword(page);
      await expect(next(page)).toHaveAttribute('aria-invalid', 'true');
      await expect(next(page)).toHaveAccessibleDescription(/That password is too common/);
      await expectEmptied(page);
    });
  });

  test.describe('lost password answers', () => {
    test.use({ expectedHttpErrors: [422] });

    test('not sure, then what to try', { tag: ['@US-35', '@a11y'] }, async ({ page, abort, expectAccessible }) => {
      const stubs = await stubAccount(page);
      stubs.password = (route) => abort(route);
      await openAccount(page);
      await changePassword(page);
      const box = page.getByRole('group', { name: /We’re not sure your password was changed/ });
      await expect(box).toBeFocused();
      await expect(box).toContainText('sign in with the new one');
      await expectEmptied(page);
      await expectAccessible();
      stubs.password = (route) => problem(route, 422, 'wrong-password');
      await changePassword(page);
      await expect(page.getByRole('alert')).toContainText('Your earlier change may have gone through');
      await expectAccessible();
    });

    test(
      'with the session gone: the signed-out page says which password',
      { tag: '@US-35' },
      async ({ page, abort }) => {
        const stubs = await stubAccount(page);
        stubs.password = (route) => {
          stubs.user = null;
          return abort(route);
        };
        await openAccount(page);
        await changePassword(page);
        await expect(heading(page)).toHaveText('You’ve been signed out');
        await expect(main(page)).toContainText('Sign in with your new password. If it’s refused, use your old one.');
      },
    );
  });

  test(
    'a customer who signs out is told so on the sign-in page, and it is announced',
    { tag: ['@US-02', '@AC-02.4', '@a11y'] },
    async ({ page, expectAccessible }) => {
      const stubs = await stubAccount(page);
      await page.route('**/api/v1/auth/logout', (route) => {
        stubs.user = null;
        return route.fulfill({ status: 204, body: '' });
      });
      await openAccount(page);
      await signOutFromHeader(page, ANA.name);
      await expect(page).toHaveURL(/\/sign-in$/);
      await expect(main(page)).toContainText('You’ve been signed out.');
      await expect(page.locator('.cdk-live-announcer-element')).toHaveText('You’ve been signed out.');
      await expectAccessible();
    },
  );

  test(
    'signed out is said once: not after a reload, nor on going back after somebody else’s session',
    { tag: ['@US-02', '@AC-02.4'] },
    async ({ page }) => {
      const stubs = await stubAccount(page);
      await page.route('**/api/v1/auth/logout', (route) => {
        stubs.user = null;
        return route.fulfill({ status: 204, body: '' });
      });
      await page.route('**/api/v1/auth/login', (route) => {
        stubs.user = BEN;
        return route.fulfill({ json: BEN });
      });
      await openAccount(page);
      await signOutFromHeader(page, ANA.name);
      await expect(main(page)).toContainText('You’ve been signed out.');
      await page.reload();
      await expect(heading(page)).toHaveText('Sign in');
      await expect(main(page)).not.toContainText('You’ve been signed out.');

      await page.getByLabel('Email address').fill(BEN.email);
      await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
      await page.getByRole('button', { name: 'Sign in', exact: true }).click();
      await expect(page).toHaveURL(/\/my\/bookings$/);
      // Ben’s session ends by itself, and coming back to the tab finds it gone.
      stubs.user = null;
      await page.evaluate(() => void document.dispatchEvent(new Event('visibilitychange')));
      await expect(heading(page)).toHaveText('You’ve been signed out');
      await page.evaluate(() => history.go(-2));
      await expect(page).toHaveURL(/\/sign-in$/);
      await expect(heading(page)).toHaveText('Sign in');
      await expect(main(page)).not.toContainText('You’ve been signed out.');
    },
  );

  for (const answered of [true, false]) {
    test(
      answered
        ? 'the password is changed after a link was asked for: nothing says to open it'
        : 'the password change is in doubt after a link was asked for: nothing says to open it, or that it is dead',
      { tag: ['@US-34', '@US-35', '@AC-34.5', '@a11y'] },
      async ({ page, abort, expectAccessible }) => {
        const stubs = await stubAccount(page);
        stubs.password = (route) => {
          if (!answered) return abort(route);
          stubs.profiles[ANA.id] = { ...stubs.profiles[ANA.id]!, pendingEmail: null };
          return route.fulfill({ status: 204, body: '' });
        };
        await openAccount(page);
        await newEmail(page).fill(NEW_EMAIL);
        await sendLink(page).click();
        const request = page.getByText(`If an email arrives at ${NEW_EMAIL}, open its link to confirm.`);
        await expect(request).toBeVisible();
        await changePassword(page);
        if (answered) await expect(main(page)).toContainText('Your email change was cancelled.');
        else await expect(main(page)).toContainText('We’re not sure your password was changed');
        await expect(request).toHaveCount(0);
        const waiting = page.getByText(`A confirmation link for ${NEW_EMAIL} hasn’t been used yet.`);
        // In doubt, the record still says that it waits.
        await expect(waiting).toHaveCount(answered ? 0 : 1);
        if (!answered) await expect(main(page)).not.toContainText(/email change (was|has been) cancelled/);
        await expectAccessible();
      },
    );
  }

  test('another account in the browser: nothing sent, forms emptied', { tag: '@US-35' }, async ({ page }) => {
    const stubs = await stubAccount(page);
    await openAccount(page);
    await newEmail(page).fill(NEW_EMAIL);
    stubs.user = BEN;
    await changePassword(page);
    await expect(page.getByRole('alert')).toContainText('A different account is signed in');
    await expect(page.getByRole('alert')).toContainText('Nothing was changed.');
    await expect(page.getByRole('alert')).toBeFocused();
    await expectEmptied(page);
    await expect(newEmail(page)).toHaveValue('');
    expect(stubs.sent).toEqual([]);
  });

  test(
    'a closure in doubt is said on a class page too, where nothing else would leave it (OI-Q15)',
    { tag: ['@US-37', '@a11y'] },
    async ({ page, abort, expectAccessible }) => {
      const stubs = await stubAccount(page);
      await page.route('**/api/v1/classes/c1', (route) => route.fulfill({ json: classDetails() }));
      await page.route('**/api/v1/me/class-states/c1', (route) =>
        route.fulfill({ json: { classId: 'c1', booking: null, waitlistEntry: null } }),
      );
      stubs.close = (route) => abort(route);
      await page.goto(CLASS_PATH);
      await expect(heading(page)).toBeVisible();
      const header = page.getByRole('banner');
      const menu = header.getByRole('button', { name: 'Menu', exact: true });
      if (await menu.isVisible()) {
        await menu.click();
        await header.getByRole('link', { name: 'My account' }).click();
      } else {
        await header.getByRole('button', { name: ANA.name }).click();
        await page.getByRole('menuitem', { name: 'My account' }).click();
      }
      await page.getByLabel('Enter your password to confirm').fill(PASSWORD);
      await page.getByRole('button', { name: 'Close my account…' }).click();
      const dialog = page.getByRole('dialog');
      await expect(dialog.locator('app-confirm-dialog')).not.toHaveClass(/(^| )opening( |$)/);
      await dialog.getByRole('button', { name: 'Close account' }).click();
      await expect(main(page)).toContainText('We’re not sure your account was closed');
      // Within the app, so that what is known of the lost answer is still there.
      await page.goBack();
      await expect(page).toHaveURL(new RegExp(`${CLASS_PATH}$`));
      await expect(heading(page)).toHaveText(classDetails().title);
      // The server has closed it after all: coming back to the tab finds no session.
      stubs.user = null;
      await page.evaluate(() => void document.dispatchEvent(new Event('visibilitychange')));
      await expect(heading(page)).toHaveText('We’re not sure your account was closed');
      await expectAccessible();
    },
  );

  test(
    'confirmed in another tab: this one names the new address when it comes back',
    { tag: '@US-34' },
    async ({ page }) => {
      const stubs = await stubAccount(page);
      stubs.profiles[ANA.id] = profileOf(ANA, { pendingEmail: NEW_EMAIL });
      await openAccount(page);
      await expect(main(page)).toContainText('hasn’t been used yet');
      stubs.profiles[ANA.id] = profileOf(ANA, { email: NEW_EMAIL, version: 2 });
      stubs.user = { ...ANA, email: NEW_EMAIL };
      await page.evaluate(() => void document.dispatchEvent(new Event('visibilitychange')));
      await expect(main(page)).not.toContainText('hasn’t been used yet');
      await expect(page.locator('input[autocomplete="username"]')).toHaveValue(NEW_EMAIL);
    },
  );

  test(
    'a forgotten current password: the way on, and the way back without signing out',
    { tag: ['@US-35', '@a11y'] },
    async ({ page, expectAccessible }) => {
      await stubAccount(page);
      await openAccount(page);
      await main(page).getByRole('link', { name: 'Forgot your password?' }).click();
      await expect(heading(page)).toHaveText('Reset your password');
      await expect(main(page)).toContainText('signs you out everywhere, here too');
      await expectAccessible();
      await main(page).getByRole('link', { name: 'Back to My account' }).click();
      await expect(page).toHaveURL(new RegExp(`${ACCOUNT_PATH}$`));
    },
  );

  test(
    'a closure in doubt is said on My bookings too, when the session is found gone (OI-Q15)',
    { tag: ['@US-37', '@a11y'] },
    async ({ page, abort, expectAccessible }) => {
      const stubs = await stubAccount(page);
      stubs.close = (route) => abort(route);
      await openAccount(page);
      await page.getByLabel('Enter your password to confirm').fill(PASSWORD);
      await page.getByRole('button', { name: 'Close my account…' }).click();
      const dialog = page.getByRole('dialog');
      await expect(dialog.locator('app-confirm-dialog')).not.toHaveClass(/(^| )opening( |$)/);
      await dialog.getByRole('button', { name: 'Close account' }).click();
      await expect(main(page)).toContainText('We’re not sure your account was closed');
      // The server has closed it after all: the next request finds no session.
      stubs.user = null;
      await page.route('**/api/v1/me/booking-items*', (route) => problem(route, 401, 'session-ended'));
      const header = page.getByRole('banner');
      const menu = header.getByRole('button', { name: 'Menu', exact: true });
      if (await menu.isVisible()) await menu.click();
      await header.getByRole('link', { name: 'My bookings' }).click();
      await expect(heading(page)).toHaveText('We’re not sure your account was closed');
      await expect(main(page)).not.toContainText('carry on where you left off');
      await expectAccessible();
      // Its own way on works.
      await main(page).getByRole('link', { name: 'Sign in' }).click();
      await expect(page).toHaveURL(/\/sign-in/);
    },
  );
});

test.describe('the email-change link', { tag: '@smoke' }, () => {
  test(
    'opening it changes nothing; the button does, once',
    { tag: ['@AC-34.2', '@a11y'] },
    async ({ page, expectAccessible }) => {
      const stubs = await stubLink(page);
      await page.goto(CONFIRM_PATH);
      await expect(heading(page)).toHaveText('Confirm your new email address');
      await expect(heading(page)).toBeFocused();
      await expect(confirmButton(page)).toBeVisible();
      await expect(page).toHaveURL(/\/confirm-email$/);
      expect(stubs.sent.map((call) => call.path)).toEqual(['/auth/link-checks']);
      await expectAccessible();
      await expectNoSidewaysScroll(page, 'confirm email');
      await confirmButton(page).click();
      await expect(heading(page)).toHaveText('Your new email address is confirmed');
      await expect(heading(page)).toBeFocused();
      await expect(page).toHaveTitle('Your new email address is confirmed | Fig Street Pottery');
      expect(stubs.sent.map((call) => call.path)).toEqual(['/auth/link-checks', '/auth/email-confirmations']);
      expect(stubs.sent.map((call) => call.referer ?? '').join()).not.toContain(TOKEN);
      const kept = await page.evaluate(() => JSON.stringify([{ ...localStorage }, { ...sessionStorage }]));
      expect(kept + (await page.title())).not.toContain(TOKEN);
      await expectAccessible();
      await page.reload();
      await expect(heading(page)).toHaveText('Open the link in your email again');
      await expectAccessible();
    },
  );

  test('Back after it: nothing of the link left in the history', { tag: '@US-34' }, async ({ page }) => {
    await stubLink(page);
    await page.goto('/privacy');
    await expect(page.getByRole('contentinfo')).toContainText('Fig Street Pottery');
    await page.waitForLoadState('networkidle');
    await page.goto(CONFIRM_PATH);
    await expect(confirmButton(page)).toBeVisible();
    await page.goBack();
    await expect(page).toHaveURL(/\/privacy$/);
    // Left only once loaded: a load cut off is logged by the browser as an error.
    await expect(page.getByRole('contentinfo')).toContainText('Fig Street Pottery');
    await page.waitForLoadState('networkidle');
    await page.goForward();
    await expect(page).toHaveURL(/\/confirm-email$/);
    await expect(heading(page)).toHaveText(/Open the link in your email again|Confirm your new email address/);
    await expect(page.getByRole('contentinfo')).toContainText('Fig Street Pottery');
    await page.waitForLoadState('networkidle');
  });

  for (const [state, title] of [
    ['EXPIRED', 'This link has expired'],
    ['USED', 'This link has already been used'],
    ['SUPERSEDED', 'This link no longer works'],
    ['INVALID', 'We can’t use this link'],
  ] as const) {
    test(`a ${state} link`, { tag: ['@AC-34.5', '@a11y'] }, async ({ page, expectAccessible }) => {
      await stubLink(page, { check: linkState(state) });
      await page.goto(CONFIRM_PATH);
      await expect(heading(page)).toHaveText(title);
      await expect(confirmButton(page)).toHaveCount(0);
      await expect(main(page).getByRole('link', { name: 'Sign in' })).toBeVisible();
      await expectAccessible();
      await expectNoSidewaysScroll(page, title);
    });
  }

  test('without a link the page shows itself and asks nothing', { tag: '@US-34' }, async ({ page }) => {
    const stubs = await stubLink(page);
    await page.goto('/confirm-email');
    await expect(heading(page)).toHaveText('Open the link in your email again');
    await expect(page).toHaveURL(/\/confirm-email$/);
    expect(stubs.sent).toEqual([]);
  });

  test('a cut-off link is judged without a request', { tag: '@US-34' }, async ({ page }) => {
    const stubs = await stubLink(page);
    await page.goto('/confirm-email#token=abc');
    await expect(heading(page)).toHaveText('We can’t use this link');
    expect(stubs.sent).toEqual([]);
  });

  test.describe('taken meanwhile', () => {
    test.use({ expectedHttpErrors: [409] });

    test('said at the press', { tag: ['@AC-34.6', '@a11y'] }, async ({ page, expectAccessible }) => {
      await stubLink(page, { confirm: (route) => problem(route, 409, 'email-in-use') });
      await page.goto(CONFIRM_PATH);
      await confirmButton(page).click();
      await expect(heading(page)).toHaveText('This email address is already in use');
      await expect(main(page)).toContainText('Your old address still works.');
      await expectAccessible();
    });
  });

  test.describe('failing', () => {
    test.use({ expectedHttpErrors: [503] });

    test('the check, then Try again', { tag: ['@US-34', '@a11y'] }, async ({ page, expectAccessible }) => {
      const stubs = await stubLink(page, { check: (route) => problem(route, 503, 'busy') });
      await page.goto(CONFIRM_PATH);
      await expect(heading(page)).toHaveText('We couldn’t check your link');
      await expectAccessible();
      stubs.check = linkState('VALID');
      await page.getByRole('button', { name: 'Try again' }).click();
      await expect(confirmButton(page)).toBeVisible();
    });

    test('busy at the press', { tag: ['@US-34', '@a11y'] }, async ({ page, expectAccessible }) => {
      const stubs = await stubLink(page, { confirm: (route) => problem(route, 503, 'busy') });
      await page.goto(CONFIRM_PATH);
      await confirmButton(page).click();
      await expect(page.getByRole('alert')).toContainText('your address hasn’t changed');
      await expectAccessible();
      stubs.confirm = confirmed;
      await confirmButton(page).click();
      await expect(heading(page)).toHaveText('Your new email address is confirmed');
    });
  });

  test('at 320px with 200% text the busy button keeps its word whole', { tag: '@US-34' }, async ({ page }) => {
    await stubLink(page, { confirm: () => new Promise<void>(() => undefined) });
    await page.setViewportSize({ width: 320, height: 640 });
    await page.goto(CONFIRM_PATH);
    await page.evaluate(() => (document.documentElement.style.fontSize = '200%'));
    await confirmButton(page).click();
    const busy = page.getByRole('button', { name: 'Confirming…' });
    // One line of text: the word's own box is not taller than a line.
    const lines = await busy.evaluate((button) => {
      const walker = document.createTreeWalker(button, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        if (!node.textContent?.includes('Confirming')) continue;
        const range = document.createRange();
        range.selectNodeContents(node);
        return new Set([...range.getClientRects()].map((rect) => Math.round(rect.top))).size;
      }
      return 0;
    });
    expect(lines).toBe(1);
  });

  test('a lost answer: not sure', { tag: ['@US-34', '@a11y'] }, async ({ page, abort, expectAccessible }) => {
    await stubLink(page, { confirm: (route) => abort(route) });
    await page.goto(CONFIRM_PATH);
    await confirmButton(page).click();
    await expect(heading(page)).toHaveText('We’re not sure your new address was confirmed');
    await expect(heading(page)).toBeFocused();
    await expect(confirmButton(page)).toBeVisible();
    await expectAccessible();
    await expectNoSidewaysScroll(page, 'not sure');
  });

  test('somebody else signed in is told', { tag: ['@US-34', '@a11y'] }, async ({ page, expectAccessible }) => {
    await stubLink(page, { user: BEN });
    await page.goto(CONFIRM_PATH);
    await expect(main(page)).toContainText('You’re signed in as Ben Cole.');
    await expectAccessible();
  });

  test('staff signed in: sign out first', { tag: ['@US-34', '@a11y'] }, async ({ page, expectAccessible }) => {
    await stubLink(page, { user: MIRA });
    await page.goto(CONFIRM_PATH);
    await expect(main(page)).toContainText('A member of staff is signed in here.');
    await expect(confirmButton(page)).toHaveCount(0);
    await expectAccessible();
  });
});

test.describe('the staff profile', { tag: '@smoke' }, () => {
  async function openProfile(page: Page) {
    await page.goto(PROFILE_PATH);
    await expect(heading(page)).toHaveText('Your profile');
  }

  test(
    'reached from the shell, with the password form and Sign out',
    { tag: ['@US-35', '@a11y'] },
    async ({ page, expectAccessible }) => {
      await stubLink(page, { user: MIRA });
      await page.goto('/office/forbidden');
      await expect(heading(page)).toBeVisible();
      const menu = page.getByRole('button', { name: 'Menu', exact: true });
      if (await menu.isVisible()) await menu.click();
      await page.getByRole('link', { name: 'Profile' }).click();
      await expect(heading(page)).toHaveText('Your profile');
      await expect(heading(page)).toBeFocused();
      await expect(page).toHaveTitle('Your profile | Fig Street Pottery back office');
      await expect(main(page)).toContainText('Signed in as Mira Chen (Teacher), mira@example.com');
      await expect(page.locator('input[autocomplete="username"]')).toHaveValue('mira@example.com');
      await expectAccessible();
      await expectNoSidewaysScroll(page, 'profile');
      await page.setViewportSize({ width: 320, height: 640 });
      await page.evaluate(() => (document.documentElement.style.fontSize = '200%'));
      await expectReadable(changeButton(page));
      await expectReadable(main(page).getByRole('button', { name: 'Sign out' }));
    },
  );

  test('the password is changed', { tag: ['@AC-35.1', '@a11y'] }, async ({ page, expectAccessible }) => {
    const stubs = await stubLink(page, { user: MIRA });
    await openProfile(page);
    await changePassword(page);
    await expect(page.getByRole('status').filter({ hasText: 'Password changed.' })).toBeVisible();
    await expectEmptied(page);
    expect(stubs.sent.map((call) => call.path)).toEqual(['/auth/password-change']);
    await expectAccessible();
  });

  test.describe('refused', () => {
    test.use({ expectedHttpErrors: [422] });

    test('a wrong current password', { tag: ['@AC-35.2', '@a11y'] }, async ({ page, expectAccessible }) => {
      await stubLink(page, { user: MIRA, password: (route) => problem(route, 422, 'wrong-password') });
      await openProfile(page);
      await changePassword(page);
      await expect(page.getByRole('alert')).toContainText('Your current password is incorrect');
      await expectEmptied(page);
      await expectAccessible();
    });
  });

  test('a lost answer: not sure', { tag: ['@US-35', '@a11y'] }, async ({ page, abort, expectAccessible }) => {
    await stubLink(page, { user: MIRA, password: (route) => abort(route) });
    await openProfile(page);
    await changePassword(page);
    await expect(page.getByRole('group', { name: /We’re not sure your password was changed/ })).toBeFocused();
    await expectAccessible();
  });

  test(
    'another member of staff: nothing sent, the box',
    { tag: ['@US-35', '@a11y'] },
    async ({ page, expectAccessible }) => {
      const stubs = await stubLink(page, { user: MIRA });
      await openProfile(page);
      await current(page).fill(PASSWORD);
      await next(page).fill(NEW_PASSWORD);
      await again(page).fill(NEW_PASSWORD);
      stubs.user = OLU;
      await changeButton(page).click();
      await expect(page.getByRole('alert')).toContainText('You’re now signed in as Olu Adeyemi.');
      await expect(page.getByRole('alert')).toBeFocused();
      await expectEmptied(page);
      expect(stubs.sent).toEqual([]);
      await expectAccessible();
    },
  );

  test(
    'nobody can be named after a lost answer: no name, no form, load the page again',
    { tag: ['@US-35', '@a11y'] },
    async ({ page, abort, expectAccessible }) => {
      let unreadable = false;
      const stubs = await stubLink(page, { user: MIRA });
      stubs.password = (route) => {
        // The session names another member of staff once, and then can't be read.
        stubs.user = OLU;
        return abort(route);
      };
      await page.route('**/api/v1/auth/me', async (route) => {
        if (unreadable) return abort(route);
        if (stubs.user === OLU) unreadable = true;
        return route.fallback();
      });
      await page.route('**/api/v1/staff/teachers', (route) => route.fulfill({ json: { content: [] } }));
      // By way of the class list, so that Back has an office page to go to.
      await page.goto('/office/classes');
      await expect(heading(page)).toHaveText('Classes');
      const banner = page.getByRole('banner');
      const menu = banner.getByRole('button', { name: 'Menu' });
      if (await menu.isVisible()) {
        await menu.click();
        await page.locator('#office-nav').getByRole('link', { name: 'Profile' }).click();
      } else {
        await banner.getByRole('link', { name: 'Profile' }).click();
      }
      await expect(heading(page)).toHaveText('Your profile');
      await changePassword(page);
      const box = page.getByRole('alert');
      await expect(box).toContainText('We can’t tell who is signed in');
      await expect(box).toBeFocused();
      await expect(main(page)).not.toContainText('Signed in as');
      await expect(main(page)).not.toContainText(MIRA.name);
      await expect(main(page).locator('form')).toHaveCount(0);
      await expectAccessible();
      await expectNoSidewaysScroll(page, 'nobody can be named');
      // The shell names nobody and offers no other page; Sign out stays.
      await expect(page.locator('body')).not.toContainText(MIRA.name);
      await expect(page.getByRole('link', { name: /Classes|Profile|View schedule/ })).toHaveCount(0);
      await expect(banner.getByRole('button', { name: 'Sign out' })).toBeVisible();
      // By the width, not by what is on screen: the check above resizes the window.
      if (page.viewportSize()!.width < 860) {
        await menu.click();
        const drawer = page.locator('#office-nav');
        await expect(drawer.getByRole('button', { name: 'Sign out' })).toBeVisible();
        await expect(drawer.getByRole('link')).toHaveCount(0);
        await expect(drawer).not.toContainText(MIRA.name);
        await page.keyboard.press('Escape');
      }
      // Back does not open the list while the session can’t be read.
      await page.goBack();
      await expect(page).toHaveURL(new RegExp(`${PROFILE_PATH}$`));
      await expect(box).toContainText('We can’t tell who is signed in');
      await expect(main(page).locator('form')).toHaveCount(0);
      expect(stubs.sent.map((call) => call.path)).toEqual(['/auth/password-change']);
      unreadable = false;
      await page.getByRole('button', { name: 'Load the page again' }).click();
      await expect(main(page)).toContainText(`Signed in as ${OLU.name}`);
      await expect(box).toHaveCount(0);
    },
  );

  test(
    'nobody can be named while the next page is still loading: it is not stayed on',
    { tag: '@US-35' },
    async ({ page, abort }) => {
      const stubs = await stubLink(page, { user: { ...MIRA, role: 'ADMIN' } });
      let fail = () => {};
      const failing = new Promise<void>((resolve) => (fail = resolve));
      let open = () => {};
      const loading = new Promise<void>((resolve) => (open = resolve));
      let holding = false;
      let chunks = 0;
      let reads = 0;
      stubs.password = (route) => {
        stubs.user = OLU;
        return abort(route);
      };
      // The session names another member of staff once, and the next read of it fails only when told to.
      await page.route('**/api/v1/auth/me', async (route) => {
        if (stubs.user !== OLU || ++reads === 1) return route.fallback();
        await failing;
        return abort(route);
      });
      // The first file of the area is its routes, loaded before the guards: the page's own code comes after them.
      await page.route('**/*.js', async (route) => {
        if (holding && ++chunks > 1) await loading;
        return route.continue();
      });
      await page.route('**/api/v1/admin/staff-accounts*', (route) =>
        route.fulfill({ json: { content: [], page: { number: 0, size: 20, totalElements: 0, totalPages: 0 } } }),
      );
      await openProfile(page);
      await changePassword(page);
      await expect.poll(() => reads).toBe(2);
      holding = true;
      if (page.viewportSize()!.width < 860) await page.getByRole('button', { name: 'Menu' }).click();
      await page.locator('#office-nav').getByRole('link', { name: 'Staff accounts' }).click();
      await expect.poll(() => chunks).toBeGreaterThan(1);
      const failed = page.waitForEvent('requestfailed', (request) => request.url().endsWith('/auth/me'));
      fail();
      await failed;
      // The shell has heard: the navigation is gone, with the page's code still on its way.
      await expect(page.getByRole('navigation', { name: 'Back office' })).toHaveCount(0);
      const opened = page.waitForURL('**/office/staff');
      open();
      await opened;
      await expect(page).toHaveURL(new RegExp(`${PROFILE_PATH}$`));
      await expect(heading(page)).toHaveText('Your profile');
      await expect(page.getByRole('alert')).toContainText('We can’t tell who is signed in');
    },
  );

  test('Sign out', { tag: '@US-35' }, async ({ page }) => {
    await stubLink(page, { user: MIRA });
    await openProfile(page);
    await main(page).getByRole('button', { name: 'Sign out' }).click();
    await expect(page).toHaveURL(/\/sign-in$/);
    await expect(main(page)).toContainText('You’ve been signed out.');
  });
});
