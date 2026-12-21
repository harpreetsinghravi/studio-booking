import { expect, test as setup } from '@playwright/test';
import { ADMIN_STATE } from '../fixtures';

/** Signs in through the API (faster and less flaky than the UI) and saves the session for admin specs. */
setup('authenticate as admin', async ({ request }) => {
  const email = process.env['E2E_ADMIN_EMAIL'];
  const password = process.env['E2E_ADMIN_PASSWORD'];
  expect(email && password, 'set E2E_ADMIN_EMAIL and E2E_ADMIN_PASSWORD').toBeTruthy();

  await request.get('/api/v1/auth/csrf');
  const state = await request.storageState();
  const xsrf = state.cookies.find((c) => c.name === 'XSRF-TOKEN')?.value ?? '';

  const response = await request.post('/api/v1/auth/login', {
    headers: { 'X-XSRF-TOKEN': xsrf },
    data: { email, password },
  });
  expect(response.status()).toBe(200);
  await request.storageState({ path: ADMIN_STATE });
});
