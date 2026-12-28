import type { Page } from '@playwright/test';
import { expect, test } from '../fixtures';

// SCR-09 (US-25, US-36, US-37): the page in order, closing with its question and result, and a refused password.

test.beforeEach(({ page }) => page.clock.setFixedTime(new Date('2027-01-04T15:00:00Z')));

const ana = { id: 'u1', name: 'Ana Ruiz', email: 'ana@example.com', role: 'CUSTOMER', status: 'ACTIVE' };

/** A signed-in customer with one booking ahead. `refuse`: the password is wrong. */
async function signedIn(page: Page, refuse = false) {
  let open = true;
  await page.route('**/api/v1/auth/me', (route) =>
    open
      ? route.fulfill({ json: ana })
      : route.fulfill({
          status: 401,
          contentType: 'application/problem+json',
          json: { type: 'x/unauthenticated', title: 'x', status: 401 },
        }),
  );
  await page.route('**/api/v1/me/profile', (route) =>
    route.fulfill({
      headers: { ETag: '"1"' },
      json: {
        id: 'u1',
        name: 'Ana Ruiz',
        email: 'ana@example.com',
        phone: '555-0142',
        status: 'ACTIVE',
        createdAt: '2027-01-01T00:00:00Z',
        version: 1,
      },
    }),
  );
  await page.route(/\/api\/v1\/me\/booking-items/, (route) =>
    route.fulfill({
      json: {
        content: [{ kind: 'BOOKING', booking: { status: 'CONFIRMED' } }],
        page: { number: 0, size: 100, totalElements: 1, totalPages: 1 },
      },
    }),
  );
  await page.route('**/api/v1/me/closure', (route) => {
    if (refuse) {
      return route.fulfill({
        status: 422,
        contentType: 'application/problem+json',
        json: { type: 'x/wrong-password', title: 'x', status: 422 },
      });
    }
    open = false;
    return route.fulfill({ status: 204 });
  });
}

const closeButton = (page: Page) => page.getByRole('button', { name: 'Close my account…' });
const confirm = (page: Page) => page.getByRole('dialog').getByRole('button', { name: 'Close account' });

async function ask(page: Page): Promise<void> {
  await page.locator('#close-password').fill('terracotta glaze kiln 22');
  await closeButton(page).click();
}

test(
  'My account reads in order: details, data, then what closing does, before its password and button',
  { tag: '@US-25' },
  async ({ page, listening }) => {
    await signedIn(page);
    await listening.open('/my/account', 'My account');
    const said = await listening.readTo(/Close my account/);
    expect(said).toMatch(
      /Your details[\s\S]*Name[\s\S]*Phone[\s\S]*Your data[\s\S]*Download my data[\s\S]*Close your account/,
    );
    expect(said).toMatch(/can.t be undone/);
    expect(said).toMatch(/We keep your name and email address only until/);
    expect(said).toMatch(/cancelled, even inside 24 hours/);
    expect(said).toMatch(/Enter your password to confirm/);
  },
);

test(
  'closing: the question with whose account and what happens, then that it is closed',
  { tag: '@AC-37.1' },
  async ({ page, listening }) => {
    await signedIn(page);
    await listening.open('/my/account', 'My account');
    const question = await listening.heard(() => ask(page));
    expect(question).toMatch(/Close Ana Ruiz.s account/);
    expect(question).toMatch(/Keep my account/);
    expect(question).toMatch(/can.t be undone/);
    const said = await listening.heard(() => confirm(page).click());
    expect(said).toMatch(/Your account is closed/);
  },
);

test('a refused password is said: the account is still open', { tag: '@AC-37.4' }, async ({ page, listening }) => {
  await signedIn(page, true);
  await listening.open('/my/account', 'My account');
  await listening.heard(() => ask(page));
  const said = await listening.heard(() => confirm(page).click());
  expect(said).toMatch(/Your password is incorrect/);
  expect(said).toMatch(/still open/);
});
