import type { Page } from '@playwright/test';
import { expect, signInAs, test } from '../fixtures';
import { activeStaff, createClass } from '../support/api';
import { listedClass, listItem, listPage } from '../support/class-list';

// Demo D1 (dev-plan §5): slice 1 from sign-in to the public site, on the real stack. Only the last two stills, a full
// class and a class that people have booked, use stubbed answers: booking comes in slice 2.

const PHONE = { width: 390, height: 844 };
const DESKTOP = { width: 1280, height: 800 };

/** One still per width, into the folder the demo page is made from. */
async function still(page: Page, name: string, { phone = false, fullPage = false } = {}): Promise<void> {
  await page.screenshot({ path: `test-results/stills/${name}.png`, fullPage });
  if (!phone) return;
  await page.setViewportSize(PHONE);
  await page.screenshot({ path: `test-results/stills/${name}-phone.png`, fullPage });
  await page.setViewportSize(DESKTOP);
}

test.use({ expectedHttpErrors: [400] });

test('slice 1: a teacher publishes a class, looks after it, and visitors see it', async ({
  page,
  browser,
  baseURL,
}) => {
  test.setTimeout(180_000);
  const mira = await activeStaff(baseURL!, 'Mira Chen');
  await createClass(baseURL!, { title: 'Pinch pots', date: '2027-01-16', teacherId: mira.id });
  await createClass(baseURL!, { title: 'Glazing workshop', date: '2027-01-21', time: '19:00', teacherId: mira.id });

  await signInAs(page, mira.email);
  await expect(page.locator('tr[mat-row]')).toHaveCount(2);
  await still(page, '1-class-list', { phone: true });

  // A start that the clock change skips is refused, with the reason.
  await page.getByRole('link', { name: 'Create a class' }).click();
  const form = page.getByRole('main');
  await form.getByLabel('Title').fill('Wheel throwing basics');
  await form
    .getByLabel('Description')
    .fill(
      'Centre a ball of clay, open it, pull up the walls. By the end of the evening you will have two small bowls.',
    );
  await form.getByLabel('Teacher').selectOption({ label: 'Mira Chen' });
  await form.getByLabel('Date').fill('2027-03-14');
  await form.getByLabel('Start time (New York)').fill('02:30');
  await form.getByLabel('Length').selectOption({ label: '2 hours' });
  await form.getByLabel('Capacity').fill('8');
  await form.getByLabel('Price, paid at the studio (optional)').fill('45');
  await form.getByRole('button', { name: 'Create class' }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'There is a problem' })).toContainText(/exist/);
  await still(page, '2-clock-change', { fullPage: true });

  await form.getByLabel('Date').fill('2027-01-12');
  await form.getByLabel('Start time (New York)').fill('18:30');
  await form.getByRole('button', { name: 'Create class' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Wheel throwing basics' })).toBeVisible();
  await expect(page.getByRole('complementary')).toContainText('8 seats left of 8');

  // What a visitor sees, signed out.
  const visitor = await browser.newPage({ baseURL, viewport: DESKTOP, reducedMotion: 'reduce' });
  await visitor.goto('/');
  await expect(visitor.getByRole('heading', { level: 3, name: 'Wheel throwing basics' })).toBeVisible();
  await still(visitor, '4-schedule', { phone: true, fullPage: true });
  await visitor.getByRole('link', { name: 'Wheel throwing basics', exact: true }).click();
  await expect(visitor.getByRole('complementary')).toContainText('8 seats left of 8');
  await still(visitor, '3-class-page', { phone: true });

  // Edit, copy, delete.
  await page.goto('/office/classes');
  await (await listedClass(page, 'Pinch pots')).getByRole('link', { name: 'Pinch pots' }).click();
  await form.getByLabel('Capacity').fill('10');
  await still(page, '5-edit', { fullPage: true });
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(await listedClass(page, 'Pinch pots')).toContainText('0 / 10');

  const menu = async (item: string) => {
    await (await listedClass(page, 'Glazing workshop')).getByRole('button', { name: /^Actions for/ }).click();
    await page.getByRole('menuitem', { name: item }).click();
  };
  await menu('Copy');
  await expect(form.getByLabel('Title')).toHaveValue('Glazing workshop');
  await expect(form.getByLabel('Date')).toHaveValue('');
  await still(page, '6-copy');
  await page.goto('/office/classes');
  await menu('Delete');
  await expect(page.getByRole('dialog')).toContainText('Nobody has booked it');
  await still(page, '7-delete-question');
  await page.getByRole('dialog').getByRole('button', { name: 'Delete class' }).click();
  await expect(page.getByText('Glazing workshop deleted.')).toBeVisible();
  await still(page, '8-deleted');

  for (const [name, path] of [
    ['9-booking-rules', '/booking-rules'],
    ['9-visit', '/visit'],
    ['9-privacy', '/privacy'],
    ['9-terms', '/terms'],
    ['9-accessibility', '/accessibility'],
  ]) {
    await visitor.goto(path);
    await expect(visitor.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(visitor.getByRole('contentinfo')).toContainText('Fig Street Pottery');
    await still(visitor, name, { fullPage: true });
  }
  await visitor.close();

  // Sample data from here on.
  await page.route(/\/api\/v1\/staff\/classes\?/, (route) =>
    route.fulfill({ json: listPage([listItem(), listItem({ id: 'x2', title: 'Pinch pots', confirmedCount: 5 })]) }),
  );
  await page.goto('/office/classes');
  await expect(page.locator('tr[mat-row]').first()).toContainText('Full');
  await still(page, '10-sample-full');
});
