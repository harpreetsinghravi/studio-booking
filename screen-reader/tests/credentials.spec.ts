import type { Page } from '@playwright/test';
import { expect, test } from '../fixtures';

// SCR-05 and the password and email sections of SCR-09 (US-34, US-35): the link page, a password change refused and
// accepted, and an email change.

test.beforeEach(({ page }) => page.clock.setFixedTime(new Date('2027-01-04T15:00:00Z')));

const ana = { id: 'u1', name: 'Ana Ruiz', email: 'ana@example.com', role: 'CUSTOMER', status: 'ACTIVE' };
const PASSWORD = 'terracotta glaze kiln 22';
const NEW_PASSWORD = 'speckled stoneware bowl 23';
const NEW_EMAIL = 'ana.ruiz@example.com';

const refusal = (status: number, slug: string) => ({
  status,
  contentType: 'application/problem+json',
  json: { type: `x/${slug}`, title: 'x', status },
});

async function signedIn(page: Page, refuse = false) {
  let pending: string | null = null;
  await page.route('**/api/v1/auth/me', (route) => route.fulfill({ json: ana }));
  await page.route('**/api/v1/me/profile', (route) =>
    route.fulfill({
      headers: { ETag: '"1"' },
      json: {
        id: 'u1',
        name: 'Ana Ruiz',
        email: 'ana@example.com',
        phone: '555-0142',
        status: 'ACTIVE',
        pendingEmail: pending,
        createdAt: '2027-01-01T00:00:00Z',
        version: 1,
      },
    }),
  );
  await page.route(/\/api\/v1\/me\/booking-items/, (route) =>
    route.fulfill({ json: { content: [], page: { number: 0, size: 100, totalElements: 0, totalPages: 0 } } }),
  );
  await page.route('**/api/v1/auth/password-change', (route) =>
    refuse ? route.fulfill(refusal(422, 'wrong-password')) : route.fulfill({ status: 204 }),
  );
  await page.route('**/api/v1/me/email-change', (route) => {
    pending = NEW_EMAIL;
    return route.fulfill({ status: 202 });
  });
}

const changeButton = (page: Page) => page.getByRole('button', { name: 'Change password' });

async function typePasswords(page: Page): Promise<void> {
  await page.locator('#current-password').fill(PASSWORD);
  await page.locator('#new-password').fill(NEW_PASSWORD);
  await page.locator('#confirm-password').fill(NEW_PASSWORD);
}

test(
  'the email link: what the button does, then that the address is confirmed',
  { tag: '@AC-34.2' },
  async ({ page, listening }) => {
    await page.route('**/api/v1/auth/link-checks', (route) =>
      route.fulfill({ json: { state: 'VALID', purpose: 'CHANGE_EMAIL' } }),
    );
    await page.route('**/api/v1/auth/email-confirmations', (route) =>
      route.fulfill({ json: { outcome: 'CONFIRMED', purpose: 'CHANGE_EMAIL' } }),
    );
    await listening.open(`/confirm-email#token=${'e'.repeat(43)}`, 'Confirm your new email address');
    const button = page.getByRole('button', { name: 'Confirm this address' });
    await expect(button).toBeVisible();
    const before = await listening.readTo(/Confirm this address/);
    expect(before).toMatch(/The account this link was made for will use the address our email was sent to/);
    const said = await listening.heard(() => button.click());
    expect(said).toMatch(/Your new email address is confirmed/);
  },
);

test('a refused password is said', { tag: '@AC-35.2' }, async ({ page, listening }) => {
  await signedIn(page, true);
  await listening.open('/my/account', 'My account');
  await typePasswords(page);
  const said = await listening.heard(() => changeButton(page).click());
  expect(said).toMatch(/There is a problem/);
  expect(said).toMatch(/Your current password is incorrect/);
});

test('a changed password is said', { tag: '@AC-35.1' }, async ({ page, listening }) => {
  await signedIn(page);
  await listening.open('/my/account', 'My account');
  await typePasswords(page);
  const said = await listening.heard(() => changeButton(page).click());
  expect(said).toMatch(/Password changed/);
  expect(said).toMatch(/other sessions were signed out/);
});

test('an email change is said', { tag: '@AC-34.1' }, async ({ page, listening }) => {
  await signedIn(page);
  await listening.open('/my/account', 'My account');
  await page.locator('#account-new-email').fill(NEW_EMAIL);
  const said = await listening.heard(() => page.getByRole('button', { name: 'Send confirmation link' }).click());
  expect(said).toMatch(/got your request/);
  // NVDA speaks an address as words: "ana at example dot com".
  expect(said).toMatch(/keep signing in with ana(@| at )example(\.| dot )com until then/);
});
