// Gate helper (dev-plan 0a, OI-3/OI-10): gives E2E and k6 a signed-in-capable first admin without any password in the
// environment. The API invites APP_ADMIN_EMAIL at start-up and emails a 72-hour set-password link (FR-73). This script
// reads that email from Mailpit, sets a random password through the real endpoints and prints the password to stdout
// (and nothing else). gate.sh keeps it in a shell variable: never written to a file or a log.
//
// Usage: BASE_URL=http://localhost:18080 MAILPIT_URL=http://localhost:18025 ADMIN_EMAIL=owner@example.com \
//          node scripts/lib/bootstrap-admin.mjs
// If the admin is already Active (a kept gate stack, GATE_KEEP_STACK=1) it requests a password reset, reads the
// RESET_PASSWORD email and sets a new password instead (needs the 0b endpoint requestPasswordReset).
import { randomBytes } from 'node:crypto';

const BASE_URL = process.env.BASE_URL;
const MAILPIT_URL = process.env.MAILPIT_URL;
const ADMIN_EMAIL = process.env.ADMIN_EMAIL;
const WAIT_MS = Number(process.env.BOOTSTRAP_WAIT_MS ?? 120_000);

const log = (message) => process.stderr.write(`bootstrap-admin: ${message}\n`);
const fail = (message) => {
  log(`FAILED: ${message}`);
  process.exit(1);
};
if (!BASE_URL || !MAILPIT_URL || !ADMIN_EMAIL) fail('set BASE_URL, MAILPIT_URL and ADMIN_EMAIL');

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// A tiny cookie jar: Node's fetch keeps none, and the API needs the XSRF-TOKEN cookie echoed in X-XSRF-TOKEN.
const jar = new Map();
async function api(path, { method = 'GET', body } = {}) {
  const headers = { Accept: 'application/json' };
  if (jar.size) headers.Cookie = [...jar].map(([k, v]) => `${k}=${v}`).join('; ');
  if (method !== 'GET') headers['X-XSRF-TOKEN'] = jar.get('XSRF-TOKEN') ?? '';
  if (body) headers['Content-Type'] = 'application/json';
  const response = await fetch(`${BASE_URL}/api/v1${path}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });
  for (const cookie of response.headers.getSetCookie()) {
    const [pair] = cookie.split(';');
    const index = pair.indexOf('=');
    jar.set(pair.slice(0, index), pair.slice(index + 1));
  }
  const text = await response.text();
  return { status: response.status, json: text ? JSON.parse(text) : null };
}

// Newest message to the admin whose subject starts with the prefix and that arrived after `since` (ms).
async function newestMail(subjectPrefix, since = 0) {
  const query = encodeURIComponent(`to:${ADMIN_EMAIL}`);
  const response = await fetch(`${MAILPIT_URL}/api/v1/search?query=${query}`);
  if (!response.ok) fail(`Mailpit search answered ${response.status}`);
  const { messages = [] } = await response.json();
  // Search by full address is not documented as exact, so filter again on the To address and the subject.
  const mine = messages
    .filter((m) => m.To?.some((t) => t.Address?.toLowerCase() === ADMIN_EMAIL.toLowerCase()))
    .filter((m) => m.Subject?.startsWith(subjectPrefix))
    .filter((m) => Date.parse(m.Created) >= since)
    .sort((a, b) => Date.parse(b.Created) - Date.parse(a.Created));
  return mine[0];
}

async function waitForToken(subjectPrefix, since = 0) {
  const deadline = Date.now() + WAIT_MS;
  while (Date.now() < deadline) {
    const summary = await newestMail(subjectPrefix, since);
    if (summary) {
      const detail = await (await fetch(`${MAILPIT_URL}/api/v1/message/${summary.ID}`)).json();
      const match = /#token=([A-Za-z0-9_-]{43,64})/.exec(detail.Text ?? '');
      if (match) return match[1];
    }
    await sleep(2000);
  }
  return undefined;
}

const password = randomBytes(24).toString('base64url'); // 32 characters, from the OS CSPRNG

async function setPassword(token) {
  const set = await api('/auth/password-sets', { method: 'POST', body: { token, newPassword: password } });
  if (set.status !== 204) fail(`password-sets answered ${set.status} ${set.json?.type ?? ''}`);
}

await api('/auth/csrf');
const token = await waitForToken('Set your password');
if (token) {
  const check = await api('/auth/link-checks', { method: 'POST', body: { token } });
  if (check.json?.state === 'VALID' && check.json?.purpose === 'SET_PASSWORD') {
    await setPassword(token);
    log('first admin activated through the set-password email');
    process.stdout.write(`${password}\n`);
    process.exit(0);
  }
  log(`newest set-password link is ${check.json?.state}: the admin is probably Active already, asking for a reset`);
}

// Active admin (kept stack): reset path, exercised from 0b.
const since = Date.now() - 5000;
const reset = await api('/auth/password-resets', { method: 'POST', body: { email: ADMIN_EMAIL } });
if (reset.status !== 202) {
  fail(
    `the admin cannot be activated (password-resets answered ${reset.status}). ` +
      'Remove the stack volumes (docker compose -p <project> down -v) and run again.',
  );
}
const resetToken = await waitForToken('Reset your password', since);
if (!resetToken) fail('no reset email arrived in Mailpit');
await setPassword(resetToken);
log('admin password replaced through the reset email');
process.stdout.write(`${password}\n`);
