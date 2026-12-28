import { readFile } from 'node:fs/promises';
import type { Page, Route } from '@playwright/test';
import { ACCOUNT_PATH, PASSWORD, exportOf, profileOf, stubAccount } from '../../support/account-stubs';
import { ANA, BEN, NOW, problem } from '../../support/booking-stubs';
import { expectInWindow, expectNoSidewaysScroll } from '../../support/layout';
import { expect, test } from '../../fixtures';

// US-25, US-36, US-37 (SCR-09) in the states a real server can't be brought into from a browser, and the account check
// of ADR-009. The API is stubbed to the contract; what the server does is in account.spec.ts and the backend tests.

test.beforeEach(({ page }) => page.clock.setFixedTime(NOW));

const heading = (page: Page) => page.getByRole('heading', { level: 1 });
const name = (page: Page) => page.getByLabel('Name', { exact: true });
const phone = (page: Page) => page.getByLabel('Phone (optional)');
const password = (page: Page) => page.getByLabel('Enter your password to confirm');
const saveButton = (page: Page) => page.getByRole('button', { name: 'Save details' });
const downloadButton = (page: Page) => page.getByRole('button', { name: 'Download my data' });
const closeButton = (page: Page) => page.getByRole('button', { name: 'Close my account…' });
const dialog = (page: Page) => page.getByRole('dialog');

/** A browser reports an aborted request itself; where the test aborts one on purpose, that is the point of it. */
const allowAborted = (page: Page) => page.removeAllListeners('console');

async function open(page: Page): Promise<void> {
  await page.goto(ACCOUNT_PATH);
  await expect(name(page)).toHaveValue('Ana Ruiz');
}

async function askToClose(page: Page, secret = PASSWORD): Promise<void> {
  await password(page).fill(secret);
  await closeButton(page).click();
  await expect(dialog(page)).toBeVisible();
}

/** The second click of a double click, and the guard that swallows it, last half a second. */
async function answerClose(page: Page, answer: 'Close account' | 'Keep my account'): Promise<void> {
  await expect(dialog(page).locator('app-confirm-dialog')).not.toHaveClass(/opening/);
  await dialog(page).getByRole('button', { name: answer }).click();
}

const refuse = (route: Route, status: number, slug: string) => problem(route, status, slug);

test(
  'the page in order: details, data, closing, with no email or password form',
  { tag: ['@US-25', '@a11y'] },
  async ({ page, expectAccessible }) => {
    await stubAccount(page);
    await open(page);
    await expect(page).toHaveTitle('My account | Fig Street Pottery');
    await expect(page.getByRole('heading', { level: 2 })).toHaveText([
      'Your details',
      'Your data',
      'Close your account',
    ]);
    const main = page.getByRole('main');
    await expect(main).toContainText('You sign in with ana@example.com.');
    await expect(main).toContainText('You can’t change your email address on this site yet.');
    await expect(main).toContainText('Your 2 bookings for classes that haven’t started are cancelled');
    await expect(main).toContainText('You are taken off the waitlist you’re on.');
    await expect(main).toContainText('We keep your name and email address only until our last emails to you are sent');
    await expect(page.getByLabel(/New email|New password|Current password/)).toHaveCount(0);
    await page.getByRole('navigation', { name: 'On this page' }).getByRole('link', { name: 'Your data' }).click();
    await expect(page.getByRole('heading', { name: 'Your data' })).toBeFocused();
    await expectAccessible();
    await expectNoSidewaysScroll(page, 'My account');
  },
);

test.describe('the header menu', () => {
  for (const width of [1280, 860, 390, 320]) {
    test(
      `leads to My account at ${width}px and marks it as the current page`,
      { tag: ['@US-25', '@a11y'] },
      async ({ page, expectAccessible }) => {
        await page.setViewportSize({ width, height: 800 });
        await stubAccount(page);
        await page.goto('/my/bookings');
        const header = page.getByRole('banner');
        if (width >= 860) {
          await header.getByRole('button', { name: 'Ana Ruiz' }).click();
          await expectAccessible();
          await page.getByRole('menuitem', { name: 'My account' }).click();
        } else {
          await header.getByRole('button', { name: 'Menu', exact: true }).click();
          await header.getByRole('link', { name: 'My account' }).click();
        }
        await expect(page).toHaveURL(new RegExp(`${ACCOUNT_PATH}$`));
        await expect(heading(page)).toHaveText('My account');
        await expect(heading(page)).toBeFocused();
        if (width >= 860) {
          await header.getByRole('button', { name: 'Ana Ruiz' }).click();
          await expect(page.getByRole('menuitem', { name: 'My account' })).toHaveAttribute('aria-current', 'page');
        } else {
          await header.getByRole('button', { name: 'Menu', exact: true }).click();
          await expect(header.getByRole('link', { name: 'My account' })).toHaveAttribute('aria-current', 'page');
        }
      },
    );
  }
});

test.describe('details', () => {
  test('saved: said, and the header takes the new name', { tag: '@AC-25.1' }, async ({ page }) => {
    const stubs = await stubAccount(page);
    await open(page);
    await name(page).fill('Ana Ruiz Gómez');
    await phone(page).fill('555-0142');
    await saveButton(page).click();
    await expect(page.getByRole('status').filter({ hasText: 'Details saved.' })).toBeVisible();
    await expect(page.getByRole('banner').getByRole('button', { name: 'Ana Ruiz Gómez' })).toBeVisible();
    expect(stubs.sent).toEqual([
      { path: '/me/profile', account: ANA.id, match: '"1"', body: { name: 'Ana Ruiz Gómez', phone: '555-0142' } },
    ]);
  });

  test(
    'an empty name is refused before sending',
    { tag: ['@AC-25.2', '@a11y'] },
    async ({ page, expectAccessible }) => {
      const stubs = await stubAccount(page);
      await open(page);
      await name(page).fill('');
      await saveButton(page).click();
      await expect(page.getByRole('alert')).toContainText('Enter your name');
      await expect(page.getByRole('alert')).toBeFocused();
      await expect(name(page)).toHaveAttribute('aria-invalid', 'true');
      expect(stubs.sent).toEqual([]);
      await expectAccessible();
    },
  );

  test('leaving with entries asks first', { tag: ['@US-25', '@a11y'] }, async ({ page, expectAccessible }) => {
    await stubAccount(page);
    await open(page);
    await name(page).fill('Ana R');
    await page.getByRole('contentinfo').getByRole('link', { name: 'Privacy notice' }).click();
    await expect(dialog(page)).toContainText('Your changes to your details will be lost.');
    await expectAccessible();
    await dialog(page).getByRole('button', { name: 'Keep editing' }).click();
    await expect(name(page)).toHaveValue('Ana R');
  });

  test.describe('changed somewhere else', () => {
    test.use({ expectedHttpErrors: [412] });

    test(
      'shows both, and takes the saved ones on request',
      { tag: ['@US-25', '@a11y'] },
      async ({ page, expectAccessible }) => {
        const stubs = await stubAccount(page);
        await open(page);
        stubs.save = (route) => {
          stubs.profiles[ANA.id] = profileOf(ANA, { name: 'Ana Elsewhere', phone: '555-9999', version: 3 });
          return refuse(route, 412, 'stale-version');
        };
        await name(page).fill('Ana Typed');
        await saveButton(page).click();
        const box = page.getByRole('group', { name: /changed somewhere else/ });
        await expect(box).toBeFocused();
        await expect(box).toContainText('Ana Elsewhere');
        await expect(name(page)).toHaveValue('Ana Typed');
        await expect(phone(page)).toHaveValue('555-9999');
        await expectAccessible();
        await expectNoSidewaysScroll(page, 'changed elsewhere');
        await expect(box).toContainText('Your changes weren’t saved. The details we have now:');
        await box.getByRole('button', { name: 'Use the saved details' }).click();
        await expect(name(page)).toHaveValue('Ana Elsewhere');
        await expect(name(page)).toBeFocused();
      },
    );
  });

  test.describe('busy and lost answers', () => {
    test.use({ expectedHttpErrors: [500, 503] });

    test('503 busy says that nothing was saved', { tag: ['@US-25', '@a11y'] }, async ({ page, expectAccessible }) => {
      const stubs = await stubAccount(page);
      await open(page);
      stubs.save = (route) => refuse(route, 503, 'busy');
      await saveButton(page).click();
      await expect(page.getByRole('alert')).toContainText('your details weren’t saved');
      await expect(page.getByRole('alert')).toBeFocused();
      await expectAccessible();
    });

    test('a lost answer that can’t be read back claims nothing', { tag: '@US-25' }, async ({ page }) => {
      const stubs = await stubAccount(page);
      await open(page);
      allowAborted(page);
      stubs.save = (route) => route.abort('connectionreset');
      stubs.read = (route) => refuse(route, 500, 'internal');
      await name(page).fill('Ana New');
      await saveButton(page).click();
      const box = page.getByRole('group', { name: /not sure your details were saved/ });
      await expect(box).toBeFocused();
      await expect(name(page)).toHaveValue('Ana New');
      await expect(page.getByRole('main')).not.toContainText('Nothing was changed');
    });

    test('an unreadable success is not sure, and saved once the read shows it', { tag: '@US-25' }, async ({ page }) => {
      const stubs = await stubAccount(page);
      await open(page);
      stubs.save = (route) => {
        stubs.profiles[ANA.id] = profileOf(ANA, { name: 'Ana New', version: 2 });
        return route.fulfill({ status: 200, contentType: 'application/json', body: '<html>' });
      };
      await name(page).fill('Ana New');
      await saveButton(page).click();
      await expect(page.getByRole('main')).toContainText('No answer came back at first, so we checked.');
    });
  });

  test.describe('can’t be loaded', () => {
    test.use({ expectedHttpErrors: [500] });

    test('no form, and Try again loads it', { tag: ['@US-25', '@a11y'] }, async ({ page, expectAccessible }) => {
      const stubs = await stubAccount(page);
      const read = stubs.read;
      stubs.read = (route) => refuse(route, 500, 'internal');
      await page.goto(ACCOUNT_PATH);
      await expect(page.getByRole('alert')).toContainText('We couldn’t load your account');
      await expect(name(page)).toHaveCount(0);
      await expectAccessible();
      stubs.read = read;
      await page.getByRole('button', { name: 'Try again' }).click();
      await expect(name(page)).toHaveValue('Ana Ruiz');
    });
  });
});

test.describe('another account has signed in', () => {
  test.use({ expectedHttpErrors: [409] });

  test(
    'saving: Ana’s entries go, the page says whose it is now, and the next save holds only Ben’s data',
    { tag: ['@US-25', '@AC-25.3', '@a11y'] },
    async ({ page, expectAccessible }) => {
      const stubs = await stubAccount(page);
      await open(page);
      // Equal versions of both profiles: If-Match alone would not have stopped it.
      const save = stubs.save;
      stubs.save = (route) => {
        stubs.user = BEN;
        stubs.save = save;
        return refuse(route, 409, 'different-account');
      };
      await name(page).fill('Ana Typed');
      await saveButton(page).click();
      const alert = page.getByRole('alert').filter({ hasText: 'A different account is signed in' });
      await expect(alert).toBeFocused();
      await expect(alert).toContainText('You’re now signed in as Ben Cole.');
      await expect(alert).toContainText('Nothing was changed.');
      await expect(alert).toContainText('is for Ben Cole’s account');
      await expect(name(page)).toHaveValue('Ben Cole');
      await expect(page.getByRole('main')).not.toContainText('ana@example.com');
      await expectAccessible();
      await expectNoSidewaysScroll(page, 'another account');
      await saveButton(page).click();
      await expect(page.getByRole('main')).toContainText('Details saved.');
      expect(stubs.sent.at(-1)).toEqual({
        path: '/me/profile',
        account: BEN.id,
        match: '"1"',
        body: { name: 'Ben Cole', phone: null },
      });
    },
  );

  test('closing: nothing is closed, and the typed password goes', { tag: '@US-37' }, async ({ page }) => {
    const stubs = await stubAccount(page);
    await open(page);
    stubs.close = (route) => {
      stubs.user = BEN;
      return refuse(route, 409, 'different-account');
    };
    await askToClose(page);
    await answerClose(page, 'Close account');
    const alert = page.getByRole('alert').filter({ hasText: 'A different account is signed in' });
    await expect(alert).toContainText('Nothing was changed.');
    await expect(alert).toBeFocused();
    await expect(password(page)).toHaveValue('');
    await expect(name(page)).toHaveValue('Ben Cole');
  });

  test('at 320px with 200% text the box is read from its start', { tag: ['@US-25', '@a11y'] }, async ({ page }) => {
    const stubs = await stubAccount(page);
    await page.setViewportSize({ width: 320, height: 568 });
    await open(page);
    await page.evaluate(() => (document.documentElement.style.fontSize = '200%'));
    stubs.save = (route) => {
      stubs.user = BEN;
      return refuse(route, 409, 'different-account');
    };
    await saveButton(page).click();
    const alert = page.getByRole('alert').filter({ hasText: 'A different account is signed in' });
    await expect(alert).toBeFocused();
    await expectInWindow(page, alert.getByText('A different account is signed in'));
  });

  test('downloading: no file, and the page says whose it is now', { tag: '@AC-36.3' }, async ({ page }) => {
    const stubs = await stubAccount(page);
    await open(page);
    let downloads = 0;
    page.on('download', () => downloads++);
    stubs.download = (route) => {
      stubs.user = BEN;
      return route.fulfill({ json: exportOf(BEN) });
    };
    await downloadButton(page).click();
    const alert = page.getByRole('alert').filter({ hasText: 'A different account is signed in' });
    await expect(alert).toContainText('Nothing was downloaded.');
    await expect(name(page)).toHaveValue('Ben Cole');
    expect(downloads).toBe(0);
  });
});

test.describe('download', () => {
  test(
    'a file, and no address to it afterwards',
    { tag: ['@AC-36.1', '@a11y'] },
    async ({ page, expectAccessible }) => {
      await stubAccount(page);
      await page.addInitScript(() => {
        const revoke = URL.revokeObjectURL.bind(URL);
        URL.revokeObjectURL = (url) => {
          document.documentElement.dataset['revoked'] = url;
          revoke(url);
        };
      });
      await open(page);
      const arrives = page.waitForEvent('download');
      await downloadButton(page).click();
      const file = await arrives;
      expect(file.suggestedFilename()).toBe('studio-booking-my-data-2027-01-04.json');
      expect(JSON.parse(await readFile(await file.path(), 'utf8'))).toEqual(exportOf(ANA));
      await expect(page.getByRole('main')).toContainText('(JSON, about 1 KB)');
      await expect(page.locator('html')).toHaveAttribute('data-revoked', /^blob:/);
      await expect(page.locator('a[download]')).toHaveCount(0);
      await expectAccessible();
      await expectNoSidewaysScroll(page, 'downloaded');
    },
  );

  test('busy while the file is made: a second press sends nothing', { tag: '@US-36' }, async ({ page }) => {
    const stubs = await stubAccount(page);
    await open(page);
    let asked = 0;
    let finish = () => {};
    const held = new Promise<void>((resolve) => (finish = resolve));
    stubs.download = async (route) => {
      asked++;
      await held;
      return route.fulfill({ json: exportOf(ANA) });
    };
    await downloadButton(page).click();
    const busy = page.getByRole('button', { name: 'Preparing your file…' });
    await expect(busy).toHaveAttribute('aria-disabled', 'true');
    await busy.click({ force: true });
    finish();
    await expect(downloadButton(page)).toBeVisible();
    expect(asked).toBe(1);
  });

  test.describe('failing', () => {
    test.use({ expectedHttpErrors: [500] });

    for (const [what, answer, message] of [
      ['a server error', (route: Route) => refuse(route, 500, 'internal'), 'We couldn’t prepare your file'],
      ['a lost connection', (route: Route) => route.abort('connectionfailed'), 'We couldn’t reach the server'],
    ] as const) {
      test(`${what} is said`, { tag: ['@US-36', '@a11y'] }, async ({ page, expectAccessible }) => {
        const stubs = await stubAccount(page);
        await open(page);
        if (what === 'a lost connection') allowAborted(page);
        stubs.download = answer;
        await downloadButton(page).click();
        await expect(page.getByRole('alert')).toContainText(message);
        await expect(page.getByRole('alert')).toContainText('nothing was downloaded');
        await expect(page.getByRole('alert')).toBeFocused();
        await expectAccessible();
      });
    }
  });
});

test.describe('closing', () => {
  test(
    'the question names the account, the safe answer has the focus, and a double click answers nothing',
    { tag: ['@US-37', '@a11y'] },
    async ({ page, expectAccessible }) => {
      const stubs = await stubAccount(page);
      await open(page);
      await password(page).fill(PASSWORD);
      await closeButton(page).dblclick();
      await expect(dialog(page)).toContainText('Close Ana Ruiz’s account?');
      await expect(dialog(page).getByRole('button', { name: 'Keep my account' })).toBeFocused();
      await expect(dialog(page)).toHaveCount(1);
      await expectAccessible();
      await answerClose(page, 'Keep my account');
      await expect(dialog(page)).toHaveCount(0);
      await expect(closeButton(page)).toBeFocused();
      // Nothing is left for the next person at this screen, and nothing is called wrong.
      await expect(password(page)).toHaveValue('');
      await expect(page.getByRole('main')).not.toContainText('Error:');
      expect(stubs.sent).toEqual([]);
    },
  );

  test(
    'closed: one request, a page that says so with the focus, and nothing of the person left',
    { tag: ['@AC-37.1', '@a11y', '@smoke'] },
    async ({ page, isMobile, expectAccessible }) => {
      const stubs = await stubAccount(page);
      await page.addInitScript(() => {
        if (!sessionStorage.getItem('seeded')) {
          localStorage.setItem(
            'return-class',
            JSON.stringify({ path: '/classes/c1', title: 'Pinch pots', until: 4102444800000 }),
          );
          sessionStorage.setItem('seeded', '1');
        }
      });
      await page.goto('/my/bookings');
      if (isMobile) {
        await page.getByRole('banner').getByRole('button', { name: 'Menu', exact: true }).click();
        await page.getByRole('banner').getByRole('link', { name: 'My account' }).click();
      } else {
        await page.getByRole('banner').getByRole('button', { name: 'Ana Ruiz' }).click();
        await page.getByRole('menuitem', { name: 'My account' }).click();
      }
      await askToClose(page);
      await answerClose(page, 'Close account');
      await expect(heading(page)).toHaveText('Your account is closed');
      await expect(heading(page)).toBeFocused();
      await expect(page).toHaveTitle('Your account is closed | Fig Street Pottery');
      await expect(page.locator('body')).not.toContainText(/Ana|555-0100|ana@example/);
      expect(await page.evaluate(() => JSON.stringify([{ ...localStorage }, { ...sessionStorage }]))).not.toMatch(
        /Ana|ana@|return-class|Pinch/,
      );
      expect(stubs.sent).toEqual([
        { path: '/me/closure', account: ANA.id, match: undefined, body: { password: PASSWORD } },
      ]);
      await expectAccessible();
      await expectNoSidewaysScroll(page, 'closed');
      // Back does not bring the account back.
      await page.goBack();
      await expect(page.getByRole('heading', { level: 1 })).not.toHaveText('My account');
      await expect(page.locator('body')).not.toContainText(/ana@example|555-0100/);
    },
  );

  test(
    'closed, and the closed page’s file can’t be loaded: the result is shown with nothing of the person',
    { tag: ['@US-37', '@a11y'] },
    async ({ page, expectAccessible }) => {
      await stubAccount(page);
      await open(page);
      await askToClose(page);
      allowAborted(page);
      let asked = 0;
      await page.route(/\.js($|\?)/, (route) => {
        asked++;
        return route.abort('connectionfailed');
      });
      await answerClose(page, 'Close account');
      await expect(heading(page)).toHaveText('Your account is closed');
      await expect(heading(page)).toBeFocused();
      await expect(page.locator('body')).not.toContainText(/ana@example|555-0100/);
      await expect(page.locator('input')).toHaveCount(0);
      // The closed page's file was asked for and refused: what it says is shown where the person is.
      expect(asked).toBeGreaterThan(0);
      await expect(page).toHaveURL(new RegExp(`${ACCOUNT_PATH}$`));
      await expect(page).toHaveTitle('Your account is closed | Fig Street Pottery');
      await expectAccessible();
    },
  );

  test('the page that says it is closed is for nobody else', { tag: '@US-37' }, async ({ page }) => {
    await stubAccount(page);
    await page.goto('/account-closed');
    await expect(page).toHaveURL(/\/$/);
    await expect(heading(page)).not.toHaveText('Your account is closed');
  });

  test.describe('refused', () => {
    test.use({ expectedHttpErrors: [422, 503] });

    for (const [what, status, slug, message] of [
      ['a wrong password', 422, 'wrong-password', 'Your password is incorrect. Your account is still open.'],
      ['too many tries', 422, 'sign-in-locked', 'Too many tries. Your account is still open.'],
      ['the address limit', 422, 'rate-limited', 'Too many tries. Your account is still open.'],
      ['a busy system', 503, 'busy', 'The system is busy, so your account is still open.'],
    ] as const) {
      test(
        `${what} is said, and takes the focus`,
        { tag: ['@AC-37.4', '@a11y'] },
        async ({ page, expectAccessible }) => {
          const stubs = await stubAccount(page);
          await open(page);
          stubs.close = (route) => refuse(route, status, slug);
          await askToClose(page);
          await answerClose(page, 'Close account');
          await expect(page.getByRole('alert')).toContainText(message);
          await expect(page.getByRole('alert')).toBeFocused();
          await expect(closeButton(page)).toBeVisible();
          await expect(password(page)).toHaveValue('');
          await expectAccessible();
          await expectNoSidewaysScroll(page, what);
        },
      );
    }
  });

  test.describe('the answer is lost', () => {
    test('still signed in: not sure', { tag: ['@US-37', '@a11y'] }, async ({ page, expectAccessible }) => {
      const stubs = await stubAccount(page);
      await open(page);
      allowAborted(page);
      stubs.close = (route) => route.abort('connectionreset');
      await askToClose(page);
      await answerClose(page, 'Close account');
      const box = page.getByRole('group', { name: /not sure your account was closed/ });
      await expect(box).toBeFocused();
      await expect(box).toContainText('it may still be open');
      await expect(page.getByRole('main')).not.toContainText('Your account is closed');
      await expectAccessible();
      await expectNoSidewaysScroll(page, 'not sure');
    });

    test('the session is gone: claims neither', { tag: ['@US-37', '@a11y'] }, async ({ page, expectAccessible }) => {
      const stubs = await stubAccount(page);
      await open(page);
      allowAborted(page);
      stubs.close = (route) => {
        stubs.user = null;
        return route.abort('connectionreset');
      };
      await askToClose(page);
      await answerClose(page, 'Close account');
      await expect(heading(page)).toHaveText('We’re not sure your account was closed');
      await expect(heading(page)).toBeFocused();
      await expect(page.getByRole('main')).not.toContainText('We’ve erased');
      await expect(page.getByRole('main').getByRole('link', { name: 'Sign in' })).toBeVisible();
      await expectAccessible();
    });
  });

  // QA Q1: the closure committed, and neither its answer nor who is signed in could be read; then the network is back.
  const finds: [string, (page: Page) => Promise<void>][] = [
    [
      'pressing close again',
      async (page) => {
        await password(page).fill(PASSWORD);
        await closeButton(page).click();
      },
    ],
    ['downloading', (page) => downloadButton(page).click()],
    [
      'saving',
      async (page) => {
        await name(page).fill('Ana R');
        await saveButton(page).click();
      },
    ],
    [
      'coming back to the tab',
      (page) => page.evaluate(() => void document.dispatchEvent(new Event('visibilitychange'))),
    ],
  ];
  const sessionGone = (page: Page) =>
    page.route(/\/api\/v1\/(auth\/me|me\/.*)$/, (route) => problem(route, 401, 'session-ended'));

  for (const [what, find] of finds) {
    test(`not sure, then ${what} finds no session: still not sure`, { tag: '@US-37' }, async ({ page }) => {
      const stubs = await stubAccount(page);
      await open(page);
      allowAborted(page);
      stubs.close = async (route) => {
        await page.route('**/api/v1/auth/me', (me) => me.abort('connectionreset'), { times: 1 });
        return route.abort('connectionreset');
      };
      await askToClose(page);
      await answerClose(page, 'Close account');
      await expect(page.getByRole('group', { name: /not sure your account was closed/ })).toBeFocused();
      await sessionGone(page);
      await find(page);
      await expect(heading(page)).toHaveText('We’re not sure your account was closed');
      await expect(heading(page)).toBeFocused();
      await expect(page).toHaveURL(/\/account-closed$/);
      await expect(page.getByRole('main')).not.toContainText('You’ve been signed out');
    });

    test(`nothing in doubt, then ${what} finds no session: signed out`, { tag: '@US-37' }, async ({ page }) => {
      await stubAccount(page);
      await open(page);
      await sessionGone(page);
      await find(page);
      await expect(heading(page)).toHaveText('You’ve been signed out');
    });
  }

  test(
    'at 320px with 200% text the question and its outcome are on screen',
    { tag: ['@US-37', '@a11y'] },
    async ({ page }) => {
      const stubs = await stubAccount(page);
      await open(page);
      allowAborted(page);
      stubs.close = (route) => route.abort('connectionreset');
      await page.setViewportSize({ width: 320, height: 568 });
      await page.evaluate(() => (document.documentElement.style.fontSize = '200%'));
      await password(page).fill(PASSWORD);
      await closeButton(page).press('Enter');
      await expect(dialog(page)).toBeVisible();
      await expectNoSidewaysScroll(page, 'the question');
      await page.setViewportSize({ width: 320, height: 568 });
      await page.evaluate(() => (document.documentElement.style.fontSize = '200%'));
      await expect(dialog(page).locator('app-confirm-dialog')).not.toHaveClass(/opening/);
      await dialog(page).getByRole('button', { name: 'Close account' }).press('Enter');
      const box = page.getByRole('group', { name: /not sure your account was closed/ });
      await expect(box).toBeFocused();
      await expectInWindow(page, box.getByText('We’re not sure your account was closed'));
    },
  );
});

test('typed while the save is on its way: kept, and said to be unsaved', { tag: '@US-25' }, async ({ page }) => {
  const stubs = await stubAccount(page);
  await open(page);
  let finish = () => {};
  const held = new Promise<void>((resolve) => (finish = resolve));
  const save = stubs.save;
  stubs.save = async (route) => {
    await held;
    return save(route);
  };
  await phone(page).fill('555-0142');
  await saveButton(page).click();
  await name(page).fill('');
  await name(page).pressSequentially('Ana Meanwhile');
  finish();
  await expect(page.getByRole('main')).toContainText('What you typed since isn’t saved yet.');
  await expect(name(page)).toHaveValue('Ana Meanwhile');
  await expect(name(page)).toBeFocused();
});

test.describe('nothing booked', () => {
  test('one line, and no cancellations', { tag: ['@US-37', '@a11y'] }, async ({ page, expectAccessible }) => {
    await stubAccount(page, { bookings: 0, places: 0 });
    await open(page);
    await expect(page.getByRole('main')).toContainText('You have no bookings or waitlist places to lose.');
    await expect(page.getByRole('main')).not.toContainText('those cancellations');
    await expectAccessible();
  });
});

test(
  'at 320px with 200% text the closed page’s heading is on screen with the focus',
  { tag: ['@US-37', '@a11y'] },
  async ({ page }) => {
    await stubAccount(page);
    await page.setViewportSize({ width: 320, height: 568 });
    await open(page);
    await page.evaluate(() => (document.documentElement.style.fontSize = '200%'));
    await password(page).fill(PASSWORD);
    await closeButton(page).press('Enter');
    await expect(dialog(page).locator('app-confirm-dialog')).not.toHaveClass(/opening/);
    await dialog(page).getByRole('button', { name: 'Close account' }).press('Enter');
    await expect(heading(page)).toHaveText('Your account is closed');
    await expect(heading(page)).toBeFocused();
    await expect(heading(page)).toBeInViewport({ ratio: 1 });
  },
);

test(
  'at 320px with 200% text the question shows that there is more below, until its end',
  { tag: ['@US-37', '@a11y'] },
  async ({ page, expectAccessible }) => {
    await stubAccount(page, { bookings: 0, places: 0 });
    await page.setViewportSize({ width: 320, height: 568 });
    await open(page);
    await page.evaluate(() => (document.documentElement.style.fontSize = '200%'));
    await password(page).fill(PASSWORD);
    await closeButton(page).press('Enter');
    const edge = dialog(page).locator('.more-below');
    await expect(edge).toHaveCount(1);
    await expectAccessible();
    await dialog(page)
      .locator('.mat-mdc-dialog-surface')
      .evaluate((surface) => (surface.scrollTop = surface.scrollHeight));
    await expect(edge).toHaveCount(0);
    // A window that holds it all has nothing more to show.
    await page.evaluate(() => (document.documentElement.style.fontSize = ''));
    await page.setViewportSize({ width: 1280, height: 800 });
    await expect(edge).toHaveCount(0);
  },
);

test('while loading, the placeholder stands where the form will', { tag: '@US-25' }, async ({ page }) => {
  const stubs = await stubAccount(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  const read = stubs.read;
  let finish = () => {};
  const held = new Promise<void>((resolve) => (finish = resolve));
  stubs.read = async (route) => {
    await held;
    return read(route);
  };
  await page.goto(ACCOUNT_PATH);
  const placeholder = await page.locator('.skeleton').boundingBox();
  finish();
  await expect(name(page)).toBeVisible();
  const section = await page.getByRole('region', { name: 'Your details' }).boundingBox();
  expect(Math.round(placeholder!.x)).toBe(Math.round(section!.x));
});
