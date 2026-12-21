import { expect, test } from '../../fixtures';

test(
  'HTML is served with a per-request style nonce and the security headers',
  { tag: ['@smoke'] },
  async ({ request }) => {
    const first = await request.get('/');
    const second = await request.get('/');
    const csp = first.headers()['content-security-policy'] ?? '';
    const nonce = csp.match(/'nonce-([^']+)'/)?.[1];
    expect(nonce, 'style nonce in CSP').toBeTruthy();
    expect(csp).not.toContain("'unsafe-inline'");
    // The build lowercases attribute names (HTML attributes are case-insensitive).
    expect((await first.text()).toLowerCase()).toContain(`ngcspnonce="${nonce}"`);
    expect(second.headers()['content-security-policy']).not.toContain(`'nonce-${nonce}'`);
    expect(first.headers()['cache-control']).toBe('no-store');
    for (const [name, value] of Object.entries({
      'x-content-type-options': 'nosniff',
      'x-frame-options': 'DENY',
      'cross-origin-opener-policy': 'same-origin',
      'cross-origin-resource-policy': 'same-origin',
    }))
      expect(first.headers()[name], name).toBe(value);
  },
);
