// The API as this check sees it: "METHOD /path" → [status, body]. Keep the shapes of docs/design/api/openapi.yaml.
const problem = (status, title) => [status, { type: 'about:blank', title, status }];

export const notStubbed = problem(404, 'Not stubbed');

const HOUR = 3_600_000;
const item = (id, title, seatsLeft, priceUsd, startAt) => {
  const start = Date.parse(startAt);
  return {
    id,
    title,
    startAt,
    startLocal: startAt.slice(0, 16),
    endAt: new Date(start + 2 * HOUR).toISOString(),
    durationMinutes: 120,
    teacherName: 'Mira Chen',
    capacity: 8,
    seatsLeft,
    status: 'SCHEDULED',
    availability: seatsLeft === 0 ? 'FULL' : 'AVAILABLE',
    waitlistOpen: seatsLeft === 0,
    priceUsd,
    promotionCutoff: new Date(start - 2 * HOUR).toISOString(),
  };
};
const wheel = item('c1', 'Wheel throwing basics', 3, '45.00', '2027-01-12T23:30:00Z');
const content = [
  wheel,
  item('c2', 'Pinch pots', 0, '35.00', '2027-01-16T15:00:00Z'),
  item('c3', 'Glazing workshop', 1, null, '2027-01-22T00:00:00Z'),
];

export const stubs = {
  'GET /api/v1/auth/csrf': [204],
  'GET /api/v1/auth/me': problem(401, 'Unauthorized'),
  'POST /api/v1/auth/login': problem(401, 'Unauthorized'),
  'GET /api/v1/studio': [
    200,
    {
      name: 'Fig Street Pottery',
      addressLines: ['41 Fig Street', 'Brooklyn, NY 11201'],
      phone: '(212) 555-0147',
      email: 'hello@example.com',
      timeZone: 'America/New_York',
    },
  ],
  'GET /api/v1/classes': [200, { content, page: { number: 0, size: 20, totalElements: 3, totalPages: 1 } }],
  'GET /api/v1/classes/c1': [
    200,
    {
      ...wheel,
      description: 'Centre a ball of clay, open it, pull up the walls. You will throw two small bowls.',
      started: false,
      cancelByIfBookedNow: '2027-01-11T23:30:00Z',
      cancellableOnlineIfBookedNow: true,
    },
  ],
};
