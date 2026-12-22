import { activeStaff, post, signedInApi, TEST_PASSWORD } from '../../support/api';
import { expect, signInAs, signInAsAdmin, test } from '../../fixtures';

test.describe('US-03 who can see staff accounts', () => {
  test.use({ expectedHttpErrors: [403] });

  test(
    'a teacher is refused the staff list and the navigation item is hidden',
    { tag: ['@US-03', '@AC-03.6', '@a11y'] },
    async ({ page, baseURL, expectAccessible }) => {
      const mira = await activeStaff(baseURL!, 'Mira Chen');
      await signInAs(page, mira.email);
      await expect(
        page.getByRole('navigation', { name: 'Back office' }).getByRole('link', { name: 'Staff accounts' }),
      ).toHaveCount(0);

      await page.goto('/office/staff');
      await expect(page.getByRole('heading', { level: 1, name: 'You don’t have access to this page' })).toBeVisible();
      await expect(page.getByText('This page is for the studio owner.')).toBeVisible();
      await expect(page.getByRole('table')).toHaveCount(0);
      await expectAccessible();

      // The server is authoritative: the API refuses her too, and returns no data.
      const api = await signedInApi(baseURL!, mira.email, TEST_PASSWORD);
      const list = await api.get('/api/v1/admin/staff-accounts');
      expect(list.status()).toBe(403);
      expect(await list.text()).not.toContain('@example.com');
      await api.dispose();
    },
  );

  test(
    'a teacher cannot create a staff account through the API',
    { tag: ['@US-03', '@AC-03.6'] },
    async ({ baseURL }) => {
      const mira = await activeStaff(baseURL!, 'Mira Chen');
      const api = await signedInApi(baseURL!, mira.email, TEST_PASSWORD);
      const response = await post(api, '/admin/staff-accounts', {
        name: 'Intruder',
        email: 'intruder@example.com',
        role: 'ADMIN',
      });
      expect(response.status()).toBe(403);
      await api.dispose();
    },
  );

  test(
    'an admin who is the only staff member sees only themselves and is offered an invitation',
    { tag: ['@US-03', '@AC-03.7', '@a11y'] },
    async ({ page, expectAccessible }) => {
      await signInAsAdmin(page);
      // Parallel tests invite other staff into the shared stack, so the real response is narrowed to the admin's
      // own row. Everything else is the real API: the real row, the real session, the real page.
      await page.route('**/api/v1/admin/staff-accounts?*', async (route) => {
        const isMe = (s: { email: string | null }) =>
          s.email?.toLowerCase() === (process.env['E2E_ADMIN_EMAIL'] ?? '').toLowerCase();
        const url = new URL(route.request().url());
        let response = await route.fetch();
        let body = await response.json();
        for (let next = 1; !body.content.some(isMe) && next < body.page.totalPages; next++) {
          url.searchParams.set('page', String(next));
          response = await route.fetch({ url: url.href });
          body = await response.json();
        }
        const me = body.content.find(isMe);
        await route.fulfill({
          response,
          json: { content: [me], page: { ...body.page, totalElements: 1, totalPages: 1 } },
        });
      });
      await page.goto('/office/staff');

      await expect(page.getByRole('row')).toHaveCount(2); // header + the admin
      await expect(page.getByRole('row').nth(1)).toContainText('(you)');
      await expect(
        page.getByText('You’re the only staff member. Invite a teacher so they can run their own classes.'),
      ).toBeVisible();
      await expect(page.getByRole('button', { name: 'Invite a staff member' })).toHaveCount(2);
      await expectAccessible();
    },
  );
});
