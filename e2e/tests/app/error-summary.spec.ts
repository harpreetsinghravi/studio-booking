import type { Page } from '@playwright/test';
import { expect, test } from '../../fixtures';
import { ACCOUNT_PATH, PASSWORD, stubAccount } from '../../support/account-stubs';
import { problem } from '../../support/booking-stubs';
import { listItem, listPage } from '../../support/class-list';

// WCAG 2.4.7 (QA 4a Q2): the error summary that takes the focus is read from its start, on every form that has one,
// after a click and after Enter. Every API call is stubbed.

const admin = { id: 'u1', email: 'owner@example.com', name: 'Olu Adeyemi', role: 'ADMIN', status: 'ACTIVE' };
const mira = {
  id: 'u2',
  email: 'mira@example.com',
  name: 'Mira Chen',
  role: 'TEACHER',
  status: 'ACTIVE',
  createdAt: '2026-12-01T10:00:00Z',
  version: 0,
};
const CLASS_ID = '11111111-1111-4111-8111-111111111111';

/** Changes are answered 503; reads are as needed by the page. */
async function stubApi(page: Page, user: typeof admin | null): Promise<void> {
  await page.route('**/api/v1/**', (route) => {
    const request = route.request();
    const call = `${request.method()} ${new URL(request.url()).pathname.replace('/api/v1', '')}`;
    switch (call) {
      case 'GET /auth/csrf':
        return route.fulfill({ status: 204 });
      case 'GET /auth/me':
        return user ? route.fulfill({ json: user }) : problem(route, 401, 'unauthenticated');
      case 'GET /studio':
        return route.fulfill({
          json: {
            name: 'Fig Street Pottery',
            addressLines: ['41 Fig Street'],
            phone: '(212) 555-0147',
            email: 'hello@example.com',
            timeZone: 'America/New_York',
          },
        });
      case 'POST /auth/link-checks':
        return route.fulfill({ json: { state: 'VALID', purpose: 'SET_PASSWORD' } });
      case 'GET /staff/teachers':
        return route.fulfill({ json: { content: [{ id: 'u1', name: 'Olu Adeyemi', role: 'ADMIN' }] } });
      case 'GET /staff/classes':
        return route.fulfill({ json: listPage([listItem({ confirmedCount: 0, waitingCount: 0 })]) });
      case `GET /staff/classes/${CLASS_ID}`:
        return route.fulfill({
          json: {
            hasHistory: false,
            title: 'Wheel throwing basics',
            startAt: '2027-01-12T23:30:00Z',
            confirmedCount: 0,
            waitingCount: 0,
            status: 'SCHEDULED',
            started: false,
          },
          headers: { ETag: '"1"' },
        });
      case 'GET /admin/staff-accounts':
        return route.fulfill({
          json: {
            content: [{ ...admin, createdAt: mira.createdAt, version: 0 }, mira],
            page: { size: 50, number: 0, totalElements: 2, totalPages: 1 },
          },
        });
      case 'GET /admin/staff-accounts/u2':
        return route.fulfill({ json: mira, headers: { ETag: '"0"' } });
      default:
        return request.method() === 'GET' ? problem(route, 404, 'not-found') : problem(route, 503, 'unavailable');
    }
  });
}

interface Place {
  readonly name: string;
  /** Opens the form and does everything but the press that fails. */
  readonly arrange: (page: Page, large: () => Promise<void>) => Promise<void>;
  readonly button: (page: Page) => ReturnType<Page['getByRole']>;
}

const button = (name: string) => (page: Page) => page.getByRole('button', { name, exact: true });
const inDialog = (name: string) => (page: Page) => page.getByRole('dialog').getByRole('button', { name, exact: true });

async function at(page: Page, path: string, large: () => Promise<void>, user: typeof admin | null = null) {
  await stubApi(page, user);
  await page.goto(path);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await large();
}

async function account(page: Page, large: () => Promise<void>, over: Parameters<typeof stubAccount>[1] = {}) {
  await stubAccount(page, over);
  await page.goto(ACCOUNT_PATH);
  await expect(page.getByLabel('Name', { exact: true })).toHaveValue('Ana Ruiz');
  await large();
}

/** A dialog that asks something ignores clicks for a moment after it opens. */
async function opened(page: Page): Promise<void> {
  await expect(page.getByRole('dialog')).toBeVisible();
  await expect(page.locator('.opening')).toHaveCount(0);
}

const PLACES: readonly Place[] = [
  { name: 'sign-in', arrange: (page, large) => at(page, '/sign-in', large), button: button('Sign in') },
  { name: 'sign-up', arrange: (page, large) => at(page, '/sign-up', large), button: button('Create account') },
  {
    name: 'forgot password',
    arrange: (page, large) => at(page, '/forgot-password', large),
    button: button('Send the link'),
  },
  {
    name: 'set password',
    arrange: (page, large) => at(page, `/set-password#token=${'a'.repeat(43)}`, large),
    button: button('Set password'),
  },
  {
    name: 'class form',
    arrange: (page, large) => at(page, '/office/classes/new', large, admin),
    button: button('Create class'),
  },
  {
    name: 'invite dialog',
    arrange: async (page, large) => {
      await at(page, '/office/staff', large, admin);
      await page.getByRole('button', { name: 'Invite a staff member' }).first().click();
      await opened(page);
    },
    button: inDialog('Send invitation'),
  },
  {
    name: 'change role dialog',
    arrange: async (page, large) => {
      await at(page, '/office/staff', large, admin);
      await page.getByRole('button', { name: 'Change role for Mira Chen' }).click();
      await opened(page);
      await page.getByRole('radio', { name: 'Admin' }).check();
    },
    button: inDialog('Save role'),
  },
  {
    name: 'deactivate dialog',
    arrange: async (page, large) => {
      await at(page, '/office/staff', large, admin);
      await page.getByRole('button', { name: 'Deactivate Mira Chen' }).click();
      await opened(page);
    },
    button: inDialog('Deactivate Mira Chen'),
  },
  {
    name: 'delete class dialog',
    arrange: async (page, large) => {
      await at(page, '/office/classes', large, admin);
      await page.getByRole('button', { name: 'Actions for Wheel throwing basics' }).click();
      await page.getByRole('menuitem', { name: 'Delete' }).click();
      await opened(page);
    },
    button: inDialog('Delete class'),
  },
  {
    name: 'account details',
    arrange: async (page, large) => {
      await account(page, large);
      await page.getByLabel('Name', { exact: true }).fill('');
    },
    button: button('Save details'),
  },
  {
    name: 'account download',
    arrange: (page, large) => account(page, large, { download: (route) => problem(route, 503, 'unavailable') }),
    button: button('Download my data'),
  },
  { name: 'close account, no password', arrange: account, button: button('Close my account…') },
];

const summaryOf = (page: Page) => page.getByRole('alert').filter({ hasText: 'There is a problem' });

/** The heading and the start of the first error are what is painted there: in the window and under nothing. */
async function expectReadFromStart(page: Page): Promise<void> {
  const summary = summaryOf(page);
  await expect(summary).toBeFocused();
  await expect
    .poll(() =>
      summary.evaluate((host) => {
        const painted = (x: number, y: number) => host.contains(document.elementFromPoint(x, y));
        const heading = host.querySelector('h2')!.getBoundingClientRect();
        const item = host.querySelector('li')!.getBoundingClientRect();
        const line = Math.min(item.height, parseFloat(getComputedStyle(host.querySelector('li')!).fontSize));
        return {
          headingTop: painted(heading.left + 4, heading.top + 3),
          headingFoot: painted(heading.left + 4, heading.bottom - 3),
          firstLine: painted(item.left + 4, item.top + line),
        };
      }),
    )
    .toEqual({ headingTop: true, headingFoot: true, firstLine: true });
}

const SIZES = [
  { width: 320, height: 256 },
  { width: 667, height: 375 },
  { width: 320, height: 640 },
];

test.use({ expectedHttpErrors: [503, 422] });

for (const size of SIZES) {
  test.describe(`at ${size.width}x${size.height} with 200% text the summary is read from its start`, () => {
    test.use({ viewport: size });
    const large = (page: Page) => () => page.evaluate(() => void (document.documentElement.style.fontSize = '200%'));

    for (const press of ['a click', 'Enter'] as const) {
      const go = async (page: Page, target: ReturnType<Place['button']>) =>
        press === 'Enter' ? target.press('Enter') : target.click();

      for (const place of PLACES) {
        test(`${place.name}, after ${press}`, { tag: '@a11y' }, async ({ page }) => {
          await place.arrange(page, large(page));
          await go(page, place.button(page));
          await expectReadFromStart(page);
        });
      }

      test(`close account, wrong password, after ${press}`, { tag: ['@US-37', '@a11y'] }, async ({ page }) => {
        await account(page, large(page), { close: (route) => problem(route, 422, 'wrong-password') });
        await page.getByLabel('Enter your password to confirm').fill(PASSWORD);
        await go(page, button('Close my account…')(page));
        await opened(page);
        await go(page, inDialog('Close account')(page));
        await expectReadFromStart(page);
      });
    }
  });
}

test.describe('in a window that shows it anyway', () => {
  test.use({ viewport: { width: 1280, height: 900 } });
  const nothing = async () => {};
  /** How far the window and everything that scrolls in it have been moved. */
  const scrolled = (page: Page) =>
    page.evaluate(
      () => window.scrollY + [...document.querySelectorAll('*')].reduce((sum, each) => sum + each.scrollTop, 0),
    );

  for (const place of PLACES.filter((each) => ['sign-in', 'sign-up', 'invite dialog'].includes(each.name))) {
    test(`${place.name}: nothing moves`, { tag: '@a11y' }, async ({ page }) => {
      await place.arrange(page, nothing);
      await place.button(page).press('Enter');
      await expectReadFromStart(page);
      expect(await scrolled(page)).toBe(0);
    });
  }
});
