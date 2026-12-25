import type { Page } from '@playwright/test';
import { expect, signInAs, test } from '../../fixtures';
import {
  activeStaff,
  adminApi,
  post,
  signedInApi,
  studioDateIn,
  TEST_PASSWORD,
  uniqueName,
  uniqueTitle,
  farDate,
} from '../../support/api';
import { calmDate, dayText, nextClockChange, zoneOf } from '../../support/studio-time';

// US-08. AC-08.6 (a signed-in customer is refused) is a backend test: there are no customer accounts before 2a.

interface Entry {
  title: string;
  teacher: string;
  date: string;
  time?: string;
  length?: string;
  capacity?: string;
  price?: string;
}

const form = (page: Page) => page.getByRole('main');
const summary = (page: Page) => page.getByRole('alert').filter({ hasText: 'There is a problem' });
const save = (page: Page) => page.getByRole('button', { name: 'Create class' });

async function fill(page: Page, entry: Entry): Promise<void> {
  await form(page).getByLabel('Title').fill(entry.title);
  await form(page).getByLabel('Description').fill('Centre a ball of clay, open it and pull up the walls.');
  await form(page).getByLabel('Teacher').selectOption({ label: entry.teacher });
  await form(page).getByLabel('Date').fill(entry.date);
  await form(page)
    .getByLabel('Start time (New York)')
    .fill(entry.time ?? '18:30');
  await form(page)
    .getByLabel('Length')
    .selectOption({ label: entry.length ?? '2 hours' });
  await form(page)
    .getByLabel('Capacity')
    .fill(entry.capacity ?? '8');
  await form(page)
    .getByLabel('Price, paid at the studio (optional)')
    .fill(entry.price ?? '45');
}

/** A teacher of this test's own, signed in and on the empty form. */
async function openForm(page: Page, baseURL: string): Promise<{ name: string; email: string }> {
  const teacher = await activeStaff(baseURL, uniqueName('Potter', 'Zed'));
  await signInAs(page, teacher.email);
  await page.goto('/office/classes/new');
  await expect(page.getByRole('heading', { level: 1, name: 'Create a class' })).toBeVisible();
  await expect(page.getByRole('option', { name: teacher.name })).toBeAttached();
  return teacher;
}

test.describe('US-08 create a class', () => {
  test.use({ expectedHttpErrors: [400] });

  test(
    'a teacher creates a class and it is on the public schedule with all its seats',
    { tag: ['@US-08', '@AC-08.1', '@a11y'] },
    async ({ page, baseURL, expectAccessible }) => {
      const teacher = await openForm(page, baseURL!);
      await expect(page).toHaveTitle('Create a class | Fig Street Pottery back office');
      await expectAccessible();

      const title = uniqueTitle('Wheel throwing basics');
      const date = calmDate(farDate());
      await fill(page, { title, teacher: teacher.name, date });
      await expect(page.getByText(`Ends ${dayText(date)}, 8:30 PM ${zoneOf(date)}.`)).toBeVisible();
      await save(page).click();

      // The new class's roster (SCR-13): nobody booked, focus on its heading.
      await expect(page.getByRole('heading', { level: 1, name: title })).toBeFocused();
      await expect(page.getByText('Class created. It’s on the public schedule.')).toBeVisible();
      await expect(page.getByRole('main')).toContainText('No one has booked yet');
      await expectAccessible();

      const listed = await (await page.request.get(`/api/v1/classes/${page.url().split('/').pop()}`)).json();
      expect(listed).toMatchObject({ title, status: 'SCHEDULED', seatsLeft: 8, teacherName: teacher.name });
    },
  );

  test(
    'a start that is not in the future is refused at the start time',
    { tag: ['@US-08', '@AC-08.2', '@a11y'] },
    async ({ page, baseURL, expectAccessible }) => {
      const teacher = await openForm(page, baseURL!);
      await fill(page, { title: uniqueTitle('Too late'), teacher: teacher.name, date: studioDateIn(-1) });
      await save(page).click();

      await expect(summary(page)).toBeFocused();
      await expect(summary(page)).toContainText('Choose a start time in the future');
      await expect(form(page).getByLabel('Start time (New York)')).toHaveAttribute('aria-invalid', 'true');
      await expect(page.getByText('Error: Choose a start time in the future')).toBeVisible();
      await expect(page).toHaveURL(/\/office\/classes\/new$/);
      await expectAccessible();
    },
  );

  test(
    'each field outside its limits shows its allowed range and nothing is saved',
    { tag: ['@US-08', '@AC-08.3', '@a11y'] },
    async ({ page, baseURL, expectAccessible }) => {
      const teacher = await openForm(page, baseURL!);
      await fill(page, { title: 'ab', teacher: teacher.name, date: farDate(), capacity: '31' });
      await save(page).click();

      await expect(page.getByText('Error: Title must be 3 to 80 characters')).toBeVisible();
      await expect(page.getByText('Error: Capacity must be 1 to 30')).toBeVisible();
      // The length is a list of allowed values only (SCR-12), with the range beside it.
      await expect(page.getByText('30 minutes to 8 hours.')).toBeVisible();
      await expect(form(page).getByLabel('Length').getByRole('option', { name: '20 minutes' })).toHaveCount(0);
      await expectAccessible();

      // 20 minutes can only be sent to the server, which refuses it by name.
      const api = await signedInApi(baseURL!, teacher.email, TEST_PASSWORD);
      const me = await (await api.get('/api/v1/auth/me')).json();
      const refused = await post(
        api,
        '/staff/classes',
        {
          title: uniqueTitle('Short'),
          description: 'Twenty minutes is too short.',
          startLocal: `${farDate()}T10:00`,
          durationMinutes: 20,
          teacherId: me.id,
          capacity: 8,
          priceUsd: null,
        },
        400,
      );
      expect((await refused.json()).errors).toContainEqual(
        expect.objectContaining({ field: 'durationMinutes', message: 'Length must be between 30 minutes and 8 hours' }),
      );
      await api.dispose();
    },
  );

  test('capacity 1 and capacity 30 are both saved', { tag: ['@US-08', '@AC-08.4'] }, async ({ page, baseURL }) => {
    const teacher = await openForm(page, baseURL!);
    for (const capacity of ['1', '30']) {
      await page.goto('/office/classes/new');
      await fill(page, { title: uniqueTitle(`Seats ${capacity}`), teacher: teacher.name, date: farDate(), capacity });
      await save(page).click();
      // Creating leads to the new class's roster (SCR-12).
      await expect(page).toHaveURL(/\/office\/classes\/[0-9a-f-]{36}$/);
      await expect(page.getByRole('main')).toContainText(`0 / ${capacity} booked`);
    }
  });

  test('only Active staff are offered as teacher', { tag: ['@US-08', '@AC-08.5'] }, async ({ page, baseURL }) => {
    const gone = await activeStaff(baseURL!, uniqueName('Gone', 'Zed'));
    const api = await adminApi(baseURL!);
    await post(api, `/admin/staff-accounts/${gone.id}/deactivate`, {}, 200);
    await api.dispose();

    const teacher = await openForm(page, baseURL!);
    await expect(page.getByRole('option', { name: teacher.name })).toHaveCount(1);
    await expect(page.getByRole('option', { name: gone.name })).toHaveCount(0);
  });

  for (const clock of [
    {
      ac: '@AC-08.7',
      season: 'spring',
      time: '02:30',
      message: (on: string) =>
        `This time doesn’t exist on ${on} because clocks go forward at 2:00 AM. Choose another time.`,
    },
    {
      ac: '@AC-08.8',
      season: 'autumn',
      time: '01:30',
      message: (on: string) =>
        `This time happens twice on ${on} because clocks go back at 2:00 AM. Choose another time.`,
    },
  ] as const) {
    test(
      `a time the ${clock.season} clock change removes or repeats is refused with the reason`,
      { tag: ['@US-08', clock.ac, '@a11y'] },
      async ({ page, baseURL, expectAccessible }) => {
        const teacher = await openForm(page, baseURL!);
        const date = nextClockChange(clock.season);
        const title = uniqueTitle('Clock change');
        await fill(page, { title, teacher: teacher.name, date, time: clock.time });
        await save(page).click();

        const message = clock.message(dayText(date));
        await expect(summary(page)).toContainText(message);
        await expect(page.getByText(`Error: ${message}`)).toBeVisible();
        await expectAccessible();

        // Another time is accepted: the refusal is lifted by the change.
        await form(page).getByLabel('Start time (New York)').fill('04:00');
        await save(page).click();
        await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible();
      },
    );
  }

  test(
    'a half-filled form is not left without asking',
    { tag: ['@US-08', '@a11y'] },
    async ({ page, baseURL, expectAccessible }) => {
      await openForm(page, baseURL!);
      await form(page).getByLabel('Title').fill('Pinch pots');
      const cancel = page.getByRole('button', { name: 'Cancel', exact: true });
      await cancel.click();
      const dialog = page.getByRole('dialog', { name: 'Leave without saving?' });
      await expect(dialog.getByRole('button', { name: 'Keep editing' })).toBeFocused();
      await expectAccessible();
      await dialog.getByRole('button', { name: 'Keep editing' }).click();
      await expect(dialog).toBeHidden();
      await expect(form(page).getByLabel('Title')).toHaveValue('Pinch pots');

      await cancel.click();
      await dialog.getByRole('button', { name: 'Leave' }).click();
      await expect(page.getByRole('heading', { level: 1, name: 'Classes' })).toBeFocused();
    },
  );

  test('a visitor is sent to sign in before the form', { tag: ['@US-08'] }, async ({ page }) => {
    await page.goto('/office/classes/new');
    await expect(page.getByRole('heading', { level: 1, name: 'Sign in' })).toBeVisible();
    await expect(page).toHaveURL(/return=%2Foffice%2Fclasses%2Fnew/);
  });
});
