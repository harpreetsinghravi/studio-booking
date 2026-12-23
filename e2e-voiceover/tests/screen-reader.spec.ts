import { screenReaderTest as test } from '@guidepup/playwright';
import { expect } from '@playwright/test';

test.use({ screenReaderStartOptions: { capture: true } });

// Everything the screen reader said goes into the report, also when a test passes: that is what a person would have listened to.
test.afterEach(async ({ screenReader }, info) => {
  const said = (await screenReader.spokenPhraseLog()).filter(Boolean);
  console.log(`--- ${info.title}\n${said.join('\n')}`);
  await info.attach('spoken', { body: said.join('\n'), contentType: 'text/plain' });
});

test('the schedule: each class with date, seats and price', async ({ page, screenReader }) => {
  await page.clock.setFixedTime(new Date('2027-01-04T15:00:00Z'));
  await page.goto('/');
  await page.getByRole('heading', { level: 3, name: 'Glazing workshop' }).waitFor();
  await screenReader.navigateToWebContent();
  for (let i = 0; i < 80; i++) {
    await screenReader.next();
    if (/Times are New York time/.test(await screenReader.lastSpokenPhrase())) break;
  }
  const said = (await screenReader.spokenPhraseLog()).join('\n');
  expect(said).toMatch(/heading,?\s+level 1/i);
  expect(said).toMatch(/2027/); // AC-09.1: the year is in what is announced
  expect(said).toMatch(/3 seats left/);
  expect(said).toMatch(/\$45, paid at the studio/);
  expect(said).toMatch(/Full/);
});

test('a refused sign-in is announced without looking for it', async ({ page, screenReader }, info) => {
  await page.goto('/sign-in');
  await page.getByRole('heading', { level: 1, name: 'Sign in' }).waitFor();
  await screenReader.navigateToWebContent();
  await page.getByRole('textbox', { name: 'Email' }).fill('mira@example.com');
  await page.locator('#sign-in-password').fill('a-wrong-password');
  // The log holds answers to commands only; speech caused by the page itself has to be captured around the action.
  const heard = await screenReader.capture(async () => {
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page.getByText('There is a problem')).toBeVisible();
    await page.waitForTimeout(3000);
  });
  console.log(`heard after the refusal: ${JSON.stringify(heard)}`);
  await info.attach('heard', { body: JSON.stringify(heard, null, 2), contentType: 'application/json' });
  expect(JSON.stringify(heard)).toMatch(/There is a problem/i);
  expect(JSON.stringify(heard)).toMatch(/Email or password is incorrect/i);
});

test('an empty sign-in form: the fields say what is wrong', async ({ page, screenReader }, info) => {
  await page.goto('/sign-in');
  await page.getByRole('heading', { level: 1, name: 'Sign in' }).waitFor();
  await screenReader.navigateToWebContent();
  const heard = [];
  heard.push(
    await screenReader.capture(async () => {
      await page.getByRole('button', { name: 'Sign in' }).click();
      await page.waitForTimeout(3000);
    }),
  );
  heard.push(
    await screenReader.capture(async () => {
      await page.getByRole('textbox', { name: 'Email' }).focus();
      await page.waitForTimeout(2000);
    }),
  );
  console.log(`heard on an empty form: ${JSON.stringify(heard)}`);
  await info.attach('heard', { body: JSON.stringify(heard, null, 2), contentType: 'application/json' });
  expect(JSON.stringify(heard[1])).toMatch(/Enter your email address/i);
});
