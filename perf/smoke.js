// G8 performance check against the production-like compose stack (nginx → API → PostgreSQL).
//   PROFILE=smoke  2 VUs, 30 s: proves the script and stack work (nightly)
//   PROFILE=load   0 → 50 VUs, hold 2 min: the release gate thresholds (default)
// Thresholds per docs/architecture/quality-gates.md G8. Results: /scripts/results/k6-summary.json.
import http from 'k6/http';
import { check, fail, sleep } from 'k6';

const BASE_URL = __ENV.BASE_URL || 'http://localhost:8080';
const PROFILE = __ENV.PROFILE || 'load';

// 50 virtual users in all: 30 visitors reading the schedule and class pages, 20 doing staff work.
function shape(profile, smokeVus, loadVus) {
  if (profile === 'smoke') return { executor: 'constant-vus', vus: smokeVus, duration: '30s' };
  return {
    executor: 'ramping-vus',
    startVUs: 0,
    stages: [
      { duration: '30s', target: loadVus },
      { duration: '2m', target: loadVus },
      { duration: '15s', target: 0 },
    ],
    gracefulRampDown: '10s',
  };
}

export const options = {
  scenarios: {
    staff: shape(PROFILE, 2, 20),
    visitors: { ...shape(PROFILE, 2, 30), exec: 'visitor' },
  },
  thresholds: {
    'http_req_duration{type:read}': ['p(95)<500'],
    'http_req_duration{type:write}': ['p(95)<800'],
    http_req_failed: [{ threshold: 'rate<0.01', abortOnFail: true, delayAbortEval: '10s' }],
    checks: ['rate>0.99'],
  },
  summaryTrendStats: ['avg', 'med', 'p(95)', 'p(99)', 'max'],
};

const STAFF = `${BASE_URL}/api/v1/admin/staff-accounts`;
const STAFF_CLASSES = `${BASE_URL}/api/v1/staff/classes`;
const SORTS = ['name,asc', 'name,desc', 'createdAt,desc'];

// One sign-in for the whole run: per-VU sign-ins from one IP would (correctly) hit the login rate limit.
export function setup() {
  const email = __ENV.K6_ADMIN_EMAIL;
  const password = __ENV.K6_ADMIN_PASSWORD;
  if (!email || !password) fail('set K6_ADMIN_EMAIL and K6_ADMIN_PASSWORD');

  http.get(`${BASE_URL}/api/v1/auth/csrf`, { tags: { name: 'setup' } });
  const before = http.cookieJar().cookiesForURL(BASE_URL);
  const login = http.post(`${BASE_URL}/api/v1/auth/login`, JSON.stringify({ email, password }), {
    headers: { 'Content-Type': 'application/json', 'X-XSRF-TOKEN': before['XSRF-TOKEN'][0] },
    tags: { name: 'setup' },
  });
  if (login.status !== 200) fail(`sign-in failed: ${login.status} ${login.body}`);
  // Sign-in clears the CSRF cookie; only this endpoint issues the next one.
  http.get(`${BASE_URL}/api/v1/auth/csrf`, { tags: { name: 'setup' } });
  const jar = http.cookieJar().cookiesForURL(BASE_URL);
  if (!jar['SESSION'] || !jar['XSRF-TOKEN']) fail(`missing session cookies after sign-in: ${Object.keys(jar)}`);
  return { session: jar['SESSION'][0], xsrf: jar['XSRF-TOKEN'][0] };
}

function pick(list) {
  return list[Math.floor(Math.random() * list.length)];
}

export default function (auth) {
  const jar = http.cookieJar();
  jar.set(BASE_URL, 'SESSION', auth.session);
  jar.set(BASE_URL, 'XSRF-TOKEN', auth.xsrf);
  const json = { 'Content-Type': 'application/json', 'X-XSRF-TOKEN': auth.xsrf };

  const roll = Math.random();
  if (roll < 0.35) {
    staffClasses();
  } else if (roll < 0.5) {
    const res = http.get(`${BASE_URL}/api/v1/studio`, { tags: { type: 'read', name: 'GET /studio' } });
    check(res, { 'studio 200': (r) => r.status === 200 });
  } else if (roll < 0.9) {
    const list = http.get(`${STAFF}?page=${Math.floor(Math.random() * 5)}&size=20&sort=${pick(SORTS)}`, {
      tags: { type: 'read', name: 'GET /admin/staff-accounts' },
    });
    check(list, { 'list 200': (r) => r.status === 200, 'list has page': (r) => r.json('page.size') === 20 });
    const ids = list.status === 200 ? list.json('content.#.id') : [];
    if (ids.length > 0) {
      const res = http.get(`${STAFF}/${pick(ids)}`, {
        tags: { type: 'read', name: 'GET /admin/staff-accounts/{id}' },
      });
      check(res, { 'detail 200': (r) => r.status === 200, 'detail has ETag': (r) => !!r.headers['Etag'] });
    }
  } else if (roll < 0.97) {
    staffLifecycle(json);
  } else {
    // A reset request for an address nobody has: the answer is the same for every address (FR-20).
    const res = http.post(
      `${BASE_URL}/api/v1/auth/password-resets`,
      JSON.stringify({ email: `k6-nobody-${__VU}-${__ITER}@example.com` }),
      { headers: json, tags: { type: 'write', name: 'POST /auth/password-resets' } },
    );
    check(res, { 'reset 202': (r) => r.status === 202 });
  }
  sleep(1 + Math.random() * 2);
}

// The staff landing page and one of its classes (SCR-11, SCR-12): both tabs, a few pages deep.
function staffClasses() {
  const period = Math.random() < 0.8 ? 'UPCOMING' : 'RECENT';
  const list = http.get(`${STAFF_CLASSES}?period=${period}&page=${Math.floor(Math.random() * 5)}&size=20`, {
    tags: { type: 'read', name: 'GET /staff/classes' },
  });
  const listed = check(list, {
    'staff classes 200': (r) => r.status === 200,
    'staff classes not empty': (r) => r.json('content.#') > 0,
  });
  if (!listed) return;
  const res = http.get(`${STAFF_CLASSES}/${pick(list.json('content.#.id'))}`, {
    tags: { type: 'read', name: 'GET /staff/classes/{id}' },
  });
  check(res, { 'staff class 200': (r) => r.status === 200, 'staff class has ETag': (r) => !!r.headers['Etag'] });
}

// The public pages, with no session: a page of the schedule, then one of its classes (SCR-01, SCR-02).
export function visitor() {
  const list = http.get(`${BASE_URL}/api/v1/classes?page=${Math.floor(Math.random() * 3)}&size=20`, {
    tags: { type: 'read', name: 'GET /classes' },
  });
  const listed = check(list, {
    'schedule 200': (r) => r.status === 200,
    'schedule has page': (r) => r.json('page.size') === 20,
  });
  const ids = listed ? list.json('content.#.id') : [];
  if (ids.length > 0) {
    const res = http.get(`${BASE_URL}/api/v1/classes/${pick(ids)}`, {
      tags: { type: 'read', name: 'GET /classes/{id}' },
    });
    check(res, { 'class 200': (r) => r.status === 200 });
  }
  sleep(1 + Math.random() * 2);
}

// Invite, set role, deactivate: the requests that lock the admin rows (RULE-20), so they are load-tested together.
// The role stays the same: only an Active account's role can change, and nobody accepts a load-test invitation.
function staffLifecycle(json) {
  const unique = `${__VU}-${__ITER}-${Date.now().toString(36)}`;
  const invited = http.post(
    STAFF,
    JSON.stringify({ name: `Load Test ${unique}`, email: `k6-${unique}@example.com`, role: 'TEACHER' }),
    { headers: json, tags: { type: 'write', name: 'POST /admin/staff-accounts' } },
  );
  if (!check(invited, { 'invite 201': (r) => r.status === 201 })) return;
  const account = `${STAFF}/${invited.json('id')}`;
  const changed = http.put(`${account}/role`, JSON.stringify({ role: 'TEACHER' }), {
    headers: { ...json, 'If-Match': invited.headers['Etag'] },
    tags: { type: 'write', name: 'PUT /admin/staff-accounts/{id}/role' },
  });
  check(changed, { 'role change 200': (r) => r.status === 200 });
  const gone = http.post(`${account}/deactivate`, null, {
    headers: json,
    tags: { type: 'write', name: 'POST /admin/staff-accounts/{id}/deactivate' },
  });
  check(gone, { 'deactivate 200': (r) => r.status === 200 });
}

export function handleSummary(data) {
  return {
    '/scripts/results/k6-summary.json': JSON.stringify(data, null, 2),
    stdout: textSummary(data),
  };
}

function textSummary(data) {
  const lines = [`k6 ${PROFILE} profile`];
  for (const [name, metric] of Object.entries(data.metrics)) {
    if (!metric.thresholds) continue;
    for (const [expr, result] of Object.entries(metric.thresholds)) {
      lines.push(
        `${result.ok ? 'PASS' : 'FAIL'}  ${name}  ${expr}  (p95=${metric.values['p(95)'] ?? '-'} rate=${metric.values.rate ?? '-'})`,
      );
    }
  }
  return lines.join('\n') + '\n';
}
