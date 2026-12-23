import { voiceOverTest as test } from '@guidepup/playwright';
import { expect } from '@playwright/test';

test.use({ voiceOverStartOptions: { capture: true } });

// Everything VoiceOver said goes into the report, also when a test passes: that is what a person would have listened to.
test.afterEach(async ({ voiceOver }, info) => {
  const said = (await voiceOver.spokenPhraseLog()).filter(Boolean);
  console.log(`--- ${info.title}\n${said.join('\n')}`);
  await info.attach('spoken', { body: said.join('\n'), contentType: 'text/plain' });
});

test('the schedule: each class with date, seats and price', async ({ page, voiceOver }) => {
  await page.clock.setFixedTime(new Date('2027-01-04T15:00:00Z'));
  await page.goto('/');
  await page.getByRole('heading', { level: 3, name: 'Glazing workshop' }).waitFor();
  await voiceOver.navigateToWebContent();
  for (let i = 0; i < 80; i++) {
    await voiceOver.next();
    if (/Times are New York time/.test(await voiceOver.lastSpokenPhrase())) break;
  }
  const said = (await voiceOver.spokenPhraseLog()).join('\n');
  expect(said).toMatch(/heading level 1.*Clay classes|Clay classes.*heading level 1/i);
  expect(said).toMatch(/2027/); // AC-09.1: the year is in what is announced
  expect(said).toMatch(/3 seats left/);
  expect(said).toMatch(/\$45, paid at the studio/);
  expect(said).toMatch(/Full/);
});

test('a refused sign-in is announced without looking for it', async ({ page, voiceOver }) => {
  await page.goto('/sign-in');
  await page.getByRole('heading', { level: 1, name: 'Sign in' }).waitFor();
  await voiceOver.navigateToWebContent();
  await page.getByRole('textbox', { name: 'Email' }).fill('mira@example.com');
  await page.locator('#sign-in-password').fill('a-wrong-password');
  await voiceOver.clearSpokenPhraseLog();
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByText('There is a problem')).toBeVisible();
  await expect
    .poll(async () => (await voiceOver.spokenPhraseLog()).join('\n'), { timeout: 20_000 })
    .toMatch(/problem|Email or password is incorrect/i);
});
