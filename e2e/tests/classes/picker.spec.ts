import { expect, test } from '../../fixtures';

// SCR-12: the date and start time must look like what they are. No data is needed: the session is stubbed.
test('the date and start time fields offer a picker', { tag: ['@US-08'] }, async ({ page, browserName }) => {
  await page.route('**/api/v1/auth/me', (route) =>
    route.fulfill({
      json: { id: 'u1', name: 'Mira Chen', email: 'mira@example.com', role: 'TEACHER', status: 'ACTIVE' },
    }),
  );
  await page.route('**/api/v1/staff/teachers', (route) => route.fulfill({ json: { content: [] } }));
  await page.goto('/office/classes/new');
  await expect(page.getByRole('heading', { level: 1, name: 'Create a class' })).toBeVisible();

  const button = page.getByRole('button', { name: 'Open calendar' });
  if (browserName === 'webkit') {
    // Safari draws no picker button of its own, so the form adds one; it leaves the typed value alone.
    await expect(button).toBeVisible();
    await button.click();
    await expect(page.getByLabel('Date', { exact: true })).toBeFocused();
  } else {
    await expect(button).toHaveCount(0);
  }
  if (browserName === 'chromium') {
    // Material hides the browser's picker buttons unless the app shows them again. They live in the input's own shadow
    // tree, which only the accessibility tree lists.
    const session = await page.context().newCDPSession(page);
    const { nodes } = await session.send('Accessibility.getFullAXTree');
    const pickers = nodes.map((node) => String(node.name?.value ?? '')).filter((name) => /picker/i.test(name));
    expect(pickers, 'date and time picker buttons').toHaveLength(2);
  }
});
