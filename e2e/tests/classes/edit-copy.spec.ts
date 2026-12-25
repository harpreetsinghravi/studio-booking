import type { Page } from '@playwright/test';
import { expect, test } from '../../fixtures';
import { ADMIN_STATE, changeClass, createClass, farDate, uniqueTitle } from '../../support/api';
import { listedClass } from '../../support/class-list';
import { calmDate, dayText } from '../../support/studio-time';

test.use({ storageState: ADMIN_STATE });

const form = (page: Page) => page.getByRole('main');
const summary = (page: Page) => page.getByRole('alert').filter({ hasText: 'There is a problem' });
const save = (page: Page) => page.getByRole('button', { name: 'Save changes' });

async function openEdit(page: Page, id: string, title: string): Promise<void> {
  await page.goto(`/office/classes/${id}/edit`);
  // A class that can no longer change is headed "Class details".
  await expect(page.getByRole('heading', { level: 1, name: /^(Edit class|Class details)$/ })).toBeVisible();
  await expect(form(page).getByLabel('Title')).toHaveValue(title);
}

/** A class of this test's own, a calm date far enough ahead. */
async function aClass(baseURL: string, name = 'Pinch pots') {
  const date = calmDate(farDate());
  const item = await createClass(baseURL, { title: uniqueTitle(name), date });
  return { ...item, date };
}

/** Stubbed states that the real server cannot be brought to yet (bookings arrive in 2a, no class can start on cue). */
async function stubClass(page: Page, over: Record<string, unknown>): Promise<string> {
  const id = '22222222-2222-4222-8222-222222222222';
  await page.route('**/api/v1/staff/teachers', (route) =>
    route.fulfill({
      json: { content: [{ id: '33333333-3333-4333-8333-333333333333', name: 'Mira Chen', role: 'TEACHER' }] },
    }),
  );
  await page.route(`**/api/v1/staff/classes/${id}`, (route) =>
    route.fulfill({
      headers: { ETag: '"1"' },
      json: {
        id,
        title: 'Pinch pots',
        description: 'A small bowl from a ball of clay.',
        startAt: '2027-01-16T15:00:00Z',
        startLocal: '2027-01-16T10:00',
        endAt: '2027-01-16T17:00:00Z',
        durationMinutes: 120,
        teacherId: '33333333-3333-4333-8333-333333333333',
        teacherName: 'Mira Chen',
        capacity: 6,
        priceUsd: '35.00',
        status: 'SCHEDULED',
        confirmedCount: 1,
        waitingCount: 0,
        hasHistory: true,
        timeLocked: false,
        started: false,
        promotionCutoff: '2027-01-16T13:00:00Z',
        createdAt: '2027-01-01T00:00:00Z',
        updatedAt: '2027-01-01T00:00:00Z',
        version: 1,
        ...over,
      },
    }),
  );
  return id;
}

test.describe('US-12 edit a class', () => {
  test(
    'moves a class nobody has booked, and the public pages show the new time and length',
    { tag: ['@US-12', '@AC-12.2', '@a11y'] },
    async ({ page, baseURL, expectAccessible }) => {
      const item = await aClass(baseURL!);
      await openEdit(page, item.id, item.title);
      await expectAccessible();
      await form(page).getByLabel('Start time (New York)').fill('11:00');
      await form(page).getByLabel('Length').selectOption({ label: '3 hours' });
      await save(page).click();

      // Back to the class's roster (SCR-12).
      await expect(page.getByRole('heading', { level: 1, name: item.title })).toBeFocused();
      await expect(page.getByText('Changes saved.')).toBeVisible();
      await page.goto(`/classes/${item.id}`);
      await expect(page.getByRole('main')).toContainText('11:00 AM – 2:00 PM');
      await expect(page.getByRole('main')).toContainText(dayText(item.date));
    },
  );

  test.describe('refusals', () => {
    test.use({ expectedHttpErrors: [412, 422] });

    test(
      'keeps date, time and length while people are booked, and says why',
      { tag: ['@US-12', '@AC-12.3', '@a11y'] },
      async ({ page, expectAccessible }) => {
        const id = await stubClass(page, { timeLocked: true });
        await openEdit(page, id, 'Pinch pots');
        await expect(form(page).getByLabel('Date')).toBeDisabled();
        await expect(form(page).getByLabel('Start time (New York)')).toBeDisabled();
        await expect(form(page).getByLabel('Length')).toBeDisabled();
        await expect(form(page).getByLabel('Title')).toBeEditable();
        await expect(form(page).getByText('The start time and length are locked.')).toBeVisible();
        await expectAccessible();
      },
    );

    test(
      'refuses a time change once someone has booked meanwhile',
      { tag: ['@US-12', '@AC-12.3', '@a11y'] },
      async ({ page, expectAccessible }) => {
        const id = await stubClass(page, {});
        const message = 'People are booked on this class. Cancel it and create a new one to change the time.';
        await page.route(`**/api/v1/staff/classes/${id}`, (route) =>
          route.request().method() === 'PUT'
            ? route.fulfill({
                status: 422,
                contentType: 'application/problem+json',
                body: JSON.stringify({ type: 'x/time-locked', title: 'x', status: 422, detail: message }),
              })
            : route.fallback(),
        );
        await openEdit(page, id, 'Pinch pots');
        await form(page).getByLabel('Start time (New York)').fill('11:00');
        await save(page).click();
        // The server's words (AC-12.3) say to cancel the class, which isn't possible before 3b (OI-G4).
        await expect(summary(page)).toContainText(
          'People are booked on this class, so its start time and length can’t be changed.',
        );
        await expect(form(page).getByLabel('Start time (New York)')).toHaveValue('10:00');
        await expectAccessible();
      },
    );

    test(
      'cannot change a class that has started',
      { tag: ['@US-12', '@AC-12.4', '@a11y'] },
      async ({ page, expectAccessible }) => {
        const id = await stubClass(page, { started: true });
        await openEdit(page, id, 'Pinch pots');
        await expect(form(page).getByText('This class has started and can’t be edited.')).toBeVisible();
        await expect(form(page).getByLabel('Title')).toBeDisabled();
        await expect(save(page)).toHaveCount(0);
        await expectAccessible();
      },
    );

    test(
      'keeps what was typed when someone else has saved meanwhile',
      { tag: ['@US-12', '@a11y'] },
      async ({ page, baseURL, expectAccessible }) => {
        const item = await aClass(baseURL!);
        await openEdit(page, item.id, item.title);
        const mine = uniqueTitle('My title');
        await form(page).getByLabel('Title').fill(mine);
        await changeClass(baseURL!, item.id, { priceUsd: '50.00' });
        await save(page).click();

        await expect(summary(page)).toContainText('Someone else changed this class');
        await expect(summary(page)).toContainText('Price: now $50, their change.');
        await expect(form(page).getByLabel('Title')).toHaveValue(mine);
        await expect(form(page).getByLabel('Price, paid at the studio (optional)')).toHaveValue('50');
        await expectAccessible();
        await save(page).click();
        await expect(page.getByRole('heading', { level: 1, name: mine })).toBeVisible();
        await page.goto('/office/classes');
        await expect(await listedClass(page, mine)).toBeVisible();
      },
    );
  });

  test.describe('a lost answer', () => {
    test.use({ expectedHttpErrors: [503] });

    test(
      'claims nothing and keeps the entries',
      { tag: ['@US-12', '@a11y'] },
      async ({ page, baseURL, expectAccessible }) => {
        const item = await aClass(baseURL!);
        await openEdit(page, item.id, item.title);
        await page.route(`**/api/v1/staff/classes/${item.id}`, (route) =>
          route.request().method() === 'PUT' ? route.fulfill({ status: 503, json: {} }) : route.continue(),
        );
        await form(page).getByLabel('Title').fill('Another title');
        await save(page).click();
        await expect(summary(page)).toContainText('We couldn’t confirm whether your changes were saved.');
        await expect(form(page).getByLabel('Title')).toHaveValue('Another title');
        await expectAccessible();
      },
    );
  });
});

test.describe('US-13 copy a class', () => {
  test(
    'opens a new-class form with everything but the start, and needs one to save',
    { tag: ['@US-13', '@AC-13.1', '@AC-13.2', '@a11y'] },
    async ({ page, baseURL, expectAccessible }) => {
      const item = await aClass(baseURL!, 'Wheel throwing basics');
      await page.goto('/office/classes');
      const row = await listedClass(page, item.title);
      await row.getByRole('button', { name: `Actions for ${item.title}` }).click();
      await page.getByRole('menuitem', { name: 'Copy' }).click();

      await expect(page.getByRole('heading', { level: 1, name: 'Create a class' })).toBeFocused();
      await expect(form(page).getByLabel('Title')).toHaveValue(item.title);
      await expect(form(page).getByLabel('Description')).toHaveValue('A small bowl from a ball of clay.');
      await expect(form(page).getByLabel('Length')).toHaveValue('120');
      await expect(form(page).getByLabel('Capacity')).toHaveValue('6');
      await expect(form(page).getByLabel('Price, paid at the studio (optional)')).toHaveValue('35');
      await expect(form(page).getByLabel('Teacher').locator('option:checked')).not.toHaveText('Choose a teacher');
      await expect(form(page).getByLabel('Date')).toHaveValue('');
      await expect(form(page).getByLabel('Start time (New York)')).toHaveValue('');
      await expectAccessible();

      await page.getByRole('button', { name: 'Create class' }).click();
      await expect(summary(page)).toContainText('Enter a start date');
      await expect(summary(page)).toContainText('Enter a start time');
      await expect(page).toHaveURL(/copyOf=/);
      await expectAccessible();
    },
  );
});
