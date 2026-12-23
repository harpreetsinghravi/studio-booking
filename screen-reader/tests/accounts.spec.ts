import type { Page } from '@playwright/test';
import { expect, test } from '../fixtures';

const problem = (status: number, slug: string) => ({
  status,
  contentType: 'application/problem+json',
  json: { type: `x/${slug}`, title: 'x', status },
});

async function fillSignUp(page: Page): Promise<void> {
  await page.locator('#sign-up-name').fill('Eve Novak');
  await page.locator('#sign-up-email').fill('eve@example.com');
  await page.locator('#sign-up-password').fill('a long enough phrase');
  await page.locator('#sign-up-adult').check();
}

const createAccount = (page: Page) => page.getByRole('button', { name: 'Create account' }).click();

test('sign-up: the form, with the terms and the privacy notice before the button', async ({ listening }) => {
  await listening.open('/sign-up', 'Create an account');
  const said = await listening.readTo(/Already have an account/);
  expect(said).toMatch(/Online booking isn.t open yet/);
  expect(said).toMatch(/18 or older/);
  expect(said).toMatch(/Terms of booking/);
  expect(said).toMatch(/Privacy notice/);
});

test('a refused sign-up names each error', async ({ page, listening }) => {
  await listening.open('/sign-up', 'Create an account');
  const said = await listening.heard(() => createAccount(page));
  expect(said).toMatch(/There is a problem/);
  expect(said).toMatch(/Enter your name/);
  expect(said).toMatch(/18 or older/);
});

test('an address that already has an account is said, with both ways on', async ({ page, listening }) => {
  await page.route('**/api/v1/auth/sign-up', (route) => route.fulfill(problem(409, 'email-in-use')));
  await listening.open('/sign-up', 'Create an account');
  await fillSignUp(page);
  const said = await listening.heard(() => createAccount(page));
  expect(said).toMatch(/An account with this email already exists/);
  expect(said).toMatch(/reset your password/);
});

test('an accepted sign-up says where the link went', async ({ page, listening }) => {
  await page.route('**/api/v1/auth/sign-up', (route) =>
    route.fulfill({ status: 201, json: { id: 'c1', status: 'UNCONFIRMED' } }),
  );
  await listening.open('/sign-up', 'Create an account');
  await fillSignUp(page);
  expect(await listening.heard(() => createAccount(page))).toMatch(/Check your email/);
  const said = await listening.readTo(/See the schedule/);
  expect(said).toMatch(/eve at example/i);
  expect(said).toMatch(/24 hours/);
});

test('a confirmed address is said without being asked for', async ({ page, listening }) => {
  // Held back until the screen reader is listening: the answer is what the check is about.
  let answer = (): void => undefined;
  const ready = new Promise<void>((resolve) => (answer = resolve));
  await page.route('**/api/v1/auth/email-confirmations', async (route) => {
    await ready;
    await route.fulfill({ json: { outcome: 'CONFIRMED', purpose: 'CONFIRM_EMAIL' } });
  });
  await listening.open(`/confirm-email#token=${'a'.repeat(43)}`, 'Confirm your email');
  expect(await listening.heard(async () => answer())).toMatch(/Your email is confirmed/);
});

test('the reminder to confirm: its words, its button and what asking again did', async ({ page, listening }) => {
  await page.route('**/api/v1/auth/me', (route) =>
    route.fulfill({
      json: { id: 'c1', email: 'eve@example.com', name: 'Eve Novak', role: 'CUSTOMER', status: 'UNCONFIRMED' },
    }),
  );
  await page.route('**/api/v1/auth/email-confirmations/resend', (route) => route.fulfill({ status: 202, body: '' }));
  await listening.open('/', 'Clay classes in Brooklyn. Pick a class, pay at the studio.');
  const read = await listening.readTo(/Send the link again/);
  expect(read).toMatch(/Confirm your email address/);
  expect(read).toMatch(/Eve Novak/);
  const said = await listening.heard(() => page.getByRole('button', { name: 'Send the link again' }).click());
  expect(said).toMatch(/We.ve sent a new link/);
});
