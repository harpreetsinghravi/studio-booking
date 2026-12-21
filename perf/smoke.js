// G8 performance check against the production-like compose stack (nginx → API → PostgreSQL).
//   PROFILE=smoke  2 VUs, 30 s: proves the script and stack work (nightly)
//   PROFILE=load   0 → 50 VUs, hold 2 min: the release gate thresholds (default)
// Thresholds per docs/architecture/quality-gates.md G8. Results: /scripts/results/k6-summary.json.
import http from 'k6/http';
import { check, fail, sleep } from 'k6';

const BASE_URL = __ENV.BASE_URL || 'http://localhost:8080';
const PROFILE = __ENV.PROFILE || 'load';

const shapes = {
  smoke: { executor: 'constant-vus', vus: 2, duration: '30s' },
  load: {
    executor: 'ramping-vus',
    startVUs: 0,
    stages: [
      { duration: '30s', target: 50 },
      { duration: '2m', target: 50 },
      { duration: '15s', target: 0 },
    ],
    gracefulRampDown: '10s',
  },
};

export const options = {
  scenarios: { users: shapes[PROFILE] },
  thresholds: {
    'http_req_duration{type:read}': ['p(95)<500'],
    'http_req_duration{type:write}': ['p(95)<800'],
    http_req_failed: [{ threshold: 'rate<0.01', abortOnFail: true, delayAbortEval: '10s' }],
    checks: ['rate>0.99'],
  },
  summaryTrendStats: ['avg', 'med', 'p(95)', 'p(99)', 'max'],
};

const SEARCH_TERMS = ['ada', 'hopper', 'turing', 'liskov', 'knuth', 'perf-user-12', 'grace lee'];
const SORTS = ['displayName,asc', 'createdAt,desc', 'email,asc'];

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
  // Sign-in rotates the CSRF token: the old cookie is cleared and a new one comes with the next response.
  http.get(`${BASE_URL}/api/v1/auth/me`, { tags: { name: 'setup' } });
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
  if (roll < 0.7) {
    const query = Math.random() < 0.5 ? `&q=${encodeURIComponent(pick(SEARCH_TERMS))}` : '';
    const res = http.get(
      `${BASE_URL}/api/v1/users?page=${Math.floor(Math.random() * 5)}&size=20&sort=${pick(SORTS)}${query}`,
      {
        tags: { type: 'read', name: 'GET /users' },
      },
    );
    check(res, { 'list 200': (r) => r.status === 200, 'list has page': (r) => r.json('page.size') === 20 });
  } else if (roll < 0.9) {
    const list = http.get(`${BASE_URL}/api/v1/users?size=20&q=${encodeURIComponent(pick(SEARCH_TERMS))}`, {
      tags: { type: 'read', name: 'GET /users' },
    });
    check(list, { 'list 200': (r) => r.status === 200 });
    const ids = list.status === 200 ? list.json('content.#.id') : [];
    if (ids.length > 0) {
      const res = http.get(`${BASE_URL}/api/v1/users/${pick(ids)}`, {
        tags: { type: 'read', name: 'GET /users/{id}' },
      });
      check(res, { 'detail 200': (r) => r.status === 200, 'detail has ETag': (r) => !!r.headers['Etag'] });
    }
  } else {
    const unique = `${__VU}-${__ITER}-${Date.now().toString(36)}`;
    const res = http.post(
      `${BASE_URL}/api/v1/users`,
      JSON.stringify({
        email: `k6-${unique}@example.com`,
        displayName: `Load Test ${unique}`,
        roles: ['USER'],
        initialPassword: `k6 passphrase ${unique}`,
      }),
      { headers: json, tags: { type: 'write', name: 'POST /users' } },
    );
    check(res, { 'create 201': (r) => r.status === 201 });
    if (res.status === 201) {
      const updated = http.put(
        `${BASE_URL}/api/v1/users/${res.json('id')}`,
        JSON.stringify({ displayName: `Load Test ${unique} (edited)`, roles: ['USER'], status: 'ACTIVE' }),
        { headers: { ...json, 'If-Match': res.headers['Etag'] }, tags: { type: 'write', name: 'PUT /users/{id}' } },
      );
      check(updated, { 'update 200': (r) => r.status === 200 });
    }
  }
  sleep(1 + Math.random() * 2);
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
