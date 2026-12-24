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

test('check your email: where the link went, what to do with it, and sending it again', async ({ page, listening }) => {
  await page.route('**/api/v1/auth/sign-up', (route) =>
    route.fulfill({ status: 201, json: { status: 'UNCONFIRMED' } }),
  );
  await listening.open('/sign-up', 'Create an account');
  await fillSignUp(page);
  expect(await listening.heard(() => createAccount(page))).toMatch(/Check your email/);
  await listening.fromTop();
  const said = await listening.readTo(/See the schedule/);
  expect(said).toMatch(/eve at example/i);
  expect(said).toMatch(/choose your password/);
  expect(said).toMatch(/24 hours/);
  expect(await listening.heard(() => page.getByRole('button', { name: 'Send it again' }).click())).toMatch(
    /try again in an hour/,
  );
});

const signUpLink = `/set-password#token=${'a'.repeat(43)}`;

async function stubLink(page: Page): Promise<void> {
  await page.route('**/api/v1/auth/link-checks', (route) =>
    route.fulfill({ json: { state: 'VALID', purpose: 'CONFIRM_EMAIL', email: 'eve@example.com' } }),
  );
}

test('choosing the password: the address, and the 18+ and terms line before the button', async ({
  page,
  listening,
}) => {
  await stubLink(page);
  await listening.open(signUpLink, 'Set your password');
  const said = await listening.readTo(/Set password, button|button, Set password/);
  expect(said).toMatch(/nothing happens until a password is set/);
  expect(said).toMatch(/Email address eve at example/);
  expect(said).toMatch(/18 or older/);
  expect(said).toMatch(/Terms of booking/);
  expect(said).toMatch(/Privacy notice/);
});

test('choosing the password: a refused one, then the account is ready', async ({ page, listening }) => {
  await stubLink(page);
  await page.route('**/api/v1/auth/password-sets', (route) => route.fulfill({ status: 204, body: '' }));
  await listening.open(signUpLink, 'Set your password');
  const submit = page.getByRole('button', { name: 'Set password' });
  const refused = await listening.heard(() => submit.click());
  expect(refused).toMatch(/There is a problem/);
  expect(refused).toMatch(/Enter a new password/);
  await page.locator('#set-password-new').fill('a long enough phrase');
  await page.locator('#set-password-confirm').fill('a long enough phrase');
  expect(await listening.heard(() => submit.click())).toMatch(/Your account is ready/);
});

test('an expired sign-up link: what happened, and what asking for a new one did', async ({ page, listening }) => {
  await page.route('**/api/v1/auth/link-checks', (route) =>
    route.fulfill({ json: { state: 'EXPIRED', purpose: 'CONFIRM_EMAIL' } }),
  );
  await page.route('**/api/v1/auth/email-confirmations/resend', (route) => route.fulfill({ status: 202, body: '' }));
  await listening.open(signUpLink, 'This link has expired');
  expect(await listening.readTo(/Send a new link/)).toMatch(/24 hours/);
  const said = await listening.heard(() => page.getByRole('button', { name: 'Send a new link' }).click());
  expect(said).toMatch(/We.ve got your request/);
});
