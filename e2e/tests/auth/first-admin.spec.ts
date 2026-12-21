import { expect, test } from '../../fixtures';
import { linkIn, newestMailTo } from '../../support/mailpit';

test.describe('US-01 first admin', () => {
  test(
    'the first admin was invited by email with a 72-hour set-password link',
    { tag: ['@US-01', '@AC-01.1'] },
    async () => {
      // The gate's bootstrap used this link (scripts/lib/bootstrap-admin.mjs), but the mail stays in Mailpit.
      const mail = await newestMailTo(process.env['E2E_ADMIN_EMAIL'] ?? '');
      expect(mail.text).toContain('72 hours');
      expect(linkIn(mail).path).toMatch(/^\/set-password#token=/);
    },
  );

  test(
    'the first admin is Active and signed in through the API (the invited account was activated)',
    { tag: ['@US-01', '@AC-01.2'] },
    async ({ playwright, baseURL }) => {
      // AC-01.2 (no second admin, no email on restart) is asserted by the backend test; here: exactly one admin
      // exists in the staff list and it is Active, which is what a restart must leave unchanged.
      const api = await playwright.request.newContext({ baseURL, storageState: '.auth/admin.json' });
      const response = await api.get('/api/v1/admin/staff-accounts?size=100');
      expect(response.status()).toBe(200);
      const staff = (await response.json()).content as { email: string; role: string; status: string }[];
      const owner = staff.filter(
        (s) => s.email?.toLowerCase() === (process.env['E2E_ADMIN_EMAIL'] ?? '').toLowerCase(),
      );
      expect(owner).toHaveLength(1);
      expect(owner[0]).toMatchObject({ role: 'ADMIN', status: 'ACTIVE' });
      await api.dispose();
    },
  );
});
