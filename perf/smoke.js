// G8 performance check against the production-like compose stack (nginx → API → PostgreSQL).
//   PROFILE=smoke  2 VUs, 30 s: proves the script and stack work (nightly)
//   PROFILE=load   0 → 50 VUs, hold 2 min: the release gate thresholds (default)
// Thresholds per docs/architecture/quality-gates.md G8. Results: /scripts/results/k6-summary.json.
import exec from 'k6/execution';
import http from 'k6/http';
import { Counter, Rate } from 'k6/metrics';
import { check, fail, sleep } from 'k6';

const BASE_URL = __ENV.BASE_URL || 'http://localhost:8080';
const PROFILE = __ENV.PROFILE || 'load';

// 50 virtual users in all: 25 visitors reading the schedule and class pages, 15 doing staff work and 10 customers
// booking seats.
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

// What the customers got done, so that a run in which nothing was booked or joined can't pass; and whether every
// answer to a change of their own data was one of those expected. A rate of its own: among all the checks, a few
// changes all refused would stay below 1%.
const bookingsMade = new Counter('bookings_made');
const joinsMade = new Counter('waitlist_joins_made');
const ownChangesExpected = new Rate('own_changes_expected');

export const options = {
  scenarios: {
    staff: shape(PROFILE, 2, 15),
    visitors: { ...shape(PROFILE, 2, 25), exec: 'visitor' },
    customers: { ...shape(PROFILE, 2, 10), exec: 'customer' },
  },
  // Time to sign up the customers, about 1 to 1.5 minutes (estimate; the run logs it): see signUpCustomers.
  setupTimeout: '3m',
  thresholds: {
    'http_req_duration{type:read}': ['p(95)<500'],
    'http_req_duration{type:write}': ['p(95)<800'],
    http_req_failed: [{ threshold: 'rate<0.01', abortOnFail: true, delayAbortEval: '10s' }],
    checks: ['rate>0.99'],
    own_changes_expected: ['rate>0.99'],
    // Well below what a run does (load: some 500 bookings and 70 joins; smoke: some 20 and 3).
    bookings_made: [PROFILE === 'smoke' ? 'count>=10' : 'count>=150'],
    waitlist_joins_made: [PROFILE === 'smoke' ? 'count>=1' : 'count>=20'],
  },
  summaryTrendStats: ['avg', 'med', 'p(95)', 'p(99)', 'max'],
};

const STAFF = `${BASE_URL}/api/v1/admin/staff-accounts`;
const STAFF_CLASSES = `${BASE_URL}/api/v1/staff/classes`;
const SORTS = ['name,asc', 'name,desc', 'createdAt,desc'];
// The stack's Mailpit, from inside the compose network: where the customers' sign-up links are read.
const MAILPIT_URL = __ENV.MAILPIT_URL || 'http://mailpit:8025';
// Taken in turn, which spreads the bookings over a customer's own limits (NFR-12: 20 an hour, 5 of one class a day).
// About a third of the tries go to one class, so some customers do pass 5 there: that 429 is a right answer.
const CUSTOMERS = 60;
// The API's email sender takes 20 messages every 15 s: the last customer's link leaves in the third run, within 45 s
// of the last sign-up. All links share one deadline, with 30 s to spare.
const LINK_WAIT_MS = (Math.ceil(CUSTOMERS / 20) * 15 + 30) * 1000;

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
  return { session: jar['SESSION'][0], xsrf: jar['XSRF-TOKEN'][0], customers: signUpCustomers() };
}

// Customers made through the real sign-up, because no seeded account can sign in (NFR-10). The password is made up
// for this run and lives only in this process.
function signUpCustomers() {
  const started = Date.now();
  const run = started.toString(36);
  const password = `k6 ${run} ${Math.random().toString(36).slice(2)}`;
  const people = [];
  for (let i = 0; i < CUSTOMERS; i += 1) {
    const person = { email: `k6-customer-${run}-${i}@example.com`, jar: new http.CookieJar() };
    send(person, '/auth/sign-up', { name: 'Load Test', email: person.email, adultConfirmed: true }, 201);
    people.push(person);
  }
  const deadline = Date.now() + LINK_WAIT_MS;
  const customers = people.map((person) => {
    send(person, '/auth/password-sets', { token: linkToken(person.email, deadline), newPassword: password }, 204);
    const signedIn = send(person, '/auth/login', { email: person.email, password }, 200);
    http.get(`${BASE_URL}/api/v1/auth/csrf`, { jar: person.jar, tags: { name: 'setup' } });
    const cookies = person.jar.cookiesForURL(BASE_URL);
    return { id: signedIn.json('id'), session: cookies['SESSION'][0], xsrf: cookies['XSRF-TOKEN'][0] };
  });
  console.log(`signed up ${CUSTOMERS} customers in ${Math.round((Date.now() - started) / 1000)} s`);
  // So that the counters exist, and their thresholds are judged, even if nothing is ever booked or joined.
  bookingsMade.add(0);
  joinsMade.add(0);
  return customers;
}

function send(person, path, body, expected) {
  if (!person.jar.cookiesForURL(BASE_URL)['XSRF-TOKEN']) {
    http.get(`${BASE_URL}/api/v1/auth/csrf`, { jar: person.jar, tags: { name: 'setup' } });
  }
  const res = http.post(`${BASE_URL}/api/v1${path}`, JSON.stringify(body), {
    jar: person.jar,
    headers: {
      'Content-Type': 'application/json',
      'X-XSRF-TOKEN': person.jar.cookiesForURL(BASE_URL)['XSRF-TOKEN'][0],
    },
    tags: { name: 'setup' },
  });
  if (res.status !== expected) fail(`${path} answered ${res.status} ${res.body}`);
  return res;
}

// What the page sends with a change to the customer's own data: the CSRF token and the account it was loaded for
// (ADR-009).
function ownHeaders(me, extra) {
  return { 'X-XSRF-TOKEN': me.xsrf, 'X-Account-Id': me.id, ...extra };
}

function linkToken(email, deadline) {
  const params = { tags: { name: 'setup' } };
  do {
    const found = http.get(`${MAILPIT_URL}/api/v1/search?query=${encodeURIComponent(`to:${email}`)}`, params);
    const id = found.status === 200 ? found.json('messages.0.ID') : undefined;
    if (id) {
      const text = http.get(`${MAILPIT_URL}/api/v1/message/${id}`, params).json('Text');
      const match = /#token=([A-Za-z0-9_-]+)/.exec(text);
      if (match) return match[1];
    }
    sleep(1);
  } while (Date.now() < deadline);
  return fail('no sign-up email arrived in time');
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
  const id = pick(list.json('content.#.id'));
  const res = http.get(`${STAFF_CLASSES}/${id}`, {
    tags: { type: 'read', name: 'GET /staff/classes/{id}' },
  });
  check(res, { 'staff class 200': (r) => r.status === 200, 'staff class has ETag': (r) => !!r.headers['Etag'] });
  // The filter on this class's teacher (SCR-11). The list names its teachers, without their ids.
  if (res.status === 200) {
    const [teacherId, teacherName] = [res.json('teacherId'), res.json('teacherName')];
    const filtered = http.get(`${STAFF_CLASSES}?period=${period}&page=0&size=20&teacherId=${teacherId}`, {
      tags: { type: 'read', name: 'GET /staff/classes?teacherId' },
    });
    check(filtered, {
      'filtered classes 200': (r) => r.status === 200,
      'filtered classes are theirs': (r) => {
        const names = r.status === 200 ? r.json('content.#.teacherName') : [];
        return names.length > 0 && names.every((name) => name === teacherName);
      },
    });
  }
  // The class roster page (SCR-13) and the customer search of its dialog (SCR-14).
  const waitlist = http.get(`${STAFF_CLASSES}/${id}/waitlist`, {
    tags: { type: 'read', name: 'GET /staff/classes/{id}/waitlist' },
  });
  check(waitlist, { 'waitlist 200': (r) => r.status === 200 });
  const search = http.get(`${BASE_URL}/api/v1/staff/customers?q=${pick(['cus', 'exa', 'zzz'])}`, {
    tags: { type: 'read', name: 'GET /staff/customers' },
  });
  check(search, { 'customer search 200': (r) => r.status === 200 });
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

// The last part of a problem's `type`; empty for an answer that isn't a problem (nginx's own 429 is a page).
function slug(res) {
  try {
    return String(res.json('type')).split('/').pop();
  } catch {
    return '';
  }
}

// Whether a change to the customer's own data got an expected answer: its success status, or one of the refusals
// named for it as "status slug".
function expected(res, name, success, refusals) {
  const right = res.status === success || refusals.includes(`${res.status} ${slug(res)}`);
  ownChangesExpected.add(right);
  check(res, { [name]: () => right });
}

// A customer looks at a class and books it (SCR-02). Three in ten go for the same class, the soonest one, so that
// bookings queue for one class lock (ADR-001). "Full", "already booked" and a customer's own limit (NFR-12) are right
// answers, not failures.
export function customer(data) {
  const me = data.customers[exec.scenario.iterationInTest % data.customers.length];
  const jar = http.cookieJar();
  jar.set(BASE_URL, 'SESSION', me.session);
  jar.set(BASE_URL, 'XSRF-TOKEN', me.xsrf);

  // My account (SCR-09) reads the profile.
  const profile = http.get(`${BASE_URL}/api/v1/me/profile`, {
    tags: { type: 'read', name: 'GET /me/profile' },
  });
  check(profile, { 'profile 200': (r) => r.status === 200, 'profile has ETag': (r) => !!r.headers['Etag'] });

  const page = Math.random() < 0.3 ? 0 : Math.floor(Math.random() * 20);
  const list = http.get(`${BASE_URL}/api/v1/classes?page=${page}&size=20`, {
    tags: { type: 'read', name: 'GET /classes' },
  });
  const ids = list.status === 200 ? list.json('content.#.id') : [];
  if (ids.length > 0) {
    // Every seventh try is for a full class of the page, if it has one, so that waitlists are joined in every run
    // (perf/seed.sql fills one class in twenty).
    const full = list.json('content').filter((item) => item.seatsLeft === 0);
    let classId = page === 0 ? ids[0] : pick(ids);
    if (full.length > 0 && exec.scenario.iterationInTest % 7 === 0) classId = full[0].id;
    const state = http.get(`${BASE_URL}/api/v1/me/class-states/${classId}`, {
      tags: { type: 'read', name: 'GET /me/class-states/{classId}' },
    });
    check(state, { 'class state 200': (r) => r.status === 200 });
    const res = http.post(`${BASE_URL}/api/v1/me/bookings`, JSON.stringify({ classId }), {
      headers: ownHeaders(me, { 'Content-Type': 'application/json' }),
      tags: { type: 'write', name: 'POST /me/bookings' },
      responseCallback: http.expectedStatuses(201, 409, 429),
    });
    expected(res, 'booking made or rightly refused', 201, [
      '409 class-full',
      '409 already-booked',
      '409 already-waiting',
      '429 rate-limited',
    ]);
    bookingsMade.add(res.status === 201 ? 1 : 0);
    if (res.status === 409 && res.json('waitlistOpen') === true) joinAndLeave(me, classId);
    myBookings(me, res);
  }
  sleep(1 + Math.random() * 2);
}

// A full class: join its waitlist and leave it again. The class may have a free seat by now (409), and another run of
// this customer may hold the entry already (409) or have ended it (422).
function joinAndLeave(me, classId) {
  const headers = ownHeaders(me, { 'Content-Type': 'application/json' });
  const joined = http.post(`${BASE_URL}/api/v1/me/waitlist-entries`, JSON.stringify({ classId }), {
    headers,
    tags: { type: 'write', name: 'POST /me/waitlist-entries' },
    responseCallback: http.expectedStatuses(201, 409, 429),
  });
  expected(joined, 'join made or rightly refused', 201, [
    '409 seats-available',
    '409 already-booked',
    '409 already-waiting',
    '429 rate-limited',
  ]);
  joinsMade.add(joined.status === 201 ? 1 : 0);
  if (joined.status !== 201) return;
  const left = http.post(`${BASE_URL}/api/v1/me/waitlist-entries/${joined.json('id')}/leave`, null, {
    headers,
    tags: { type: 'write', name: 'POST /me/waitlist-entries/{id}/leave' },
    responseCallback: http.expectedStatuses(200, 422),
  });
  expected(left, 'left or rightly refused', 200, ['422 entry-not-waiting']);
}

// My bookings (SCR-08), then cancelling what was just booked, so that a freed seat queues for the same class lock. A
// class that starts within 24 hours can't be cancelled online: 422 is a right answer there.
function myBookings(me, booked) {
  const mine = http.get(`${BASE_URL}/api/v1/me/booking-items?scope=UPCOMING`, {
    tags: { type: 'read', name: 'GET /me/booking-items' },
  });
  check(mine, { 'my bookings 200': (r) => r.status === 200 });
  if (booked.status !== 201) return;
  const res = http.post(`${BASE_URL}/api/v1/me/bookings/${booked.json('id')}/cancel`, null, {
    headers: ownHeaders(me),
    tags: { type: 'write', name: 'POST /me/bookings/{id}/cancel' },
    responseCallback: http.expectedStatuses(200, 422),
  });
  expected(res, 'cancelled or rightly refused', 200, ['422 too-late-to-cancel']);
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
