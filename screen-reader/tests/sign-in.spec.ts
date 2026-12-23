import { expect, test } from '../fixtures';

test('a refused sign-in says why', async ({ page, listening }) => {
  await listening.open('/sign-in', 'Sign in');
  await page.locator('#sign-in-email').fill('mira@example.com');
  await page.locator('#sign-in-password').fill('a-wrong-password');
  const said = await listening.heard(() => page.getByRole('button', { name: 'Sign in' }).click());
  expect(said).toMatch(/There is a problem/);
  expect(said).toMatch(/Email or password is incorrect/);
});

test('an empty sign-in form names each error, and the field repeats its own', async ({ page, listening }) => {
  await listening.open('/sign-in', 'Sign in');
  const said = await listening.heard(() => page.getByRole('button', { name: 'Sign in' }).click());
  expect(said).toMatch(/Enter your email address/);
  expect(said).toMatch(/Enter your password/);
  expect(await listening.heard(() => page.locator('#sign-in-email').focus())).toMatch(/Enter your email address/);
});
