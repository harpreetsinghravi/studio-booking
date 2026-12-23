// The production build with fixed API answers: what is tested here is what VoiceOver says, not the server.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';

const ROOT = process.env.APP_DIST ?? '../frontend/dist/frontend/browser';
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.json': 'application/json' };
const start = new Date('2027-01-12T23:30:00Z');
const item = (id, title, seatsLeft, priceUsd, day) => {
  const startAt = new Date(start.getTime() + day * 86_400_000).toISOString();
  return {
    id, title, startAt, startLocal: startAt.slice(0, 16), endAt: new Date(Date.parse(startAt) + 7_200_000).toISOString(), durationMinutes: 120,
    teacherName: 'Mira Chen', capacity: 8, seatsLeft, status: 'SCHEDULED', availability: seatsLeft ? 'AVAILABLE' : 'FULL', waitlistOpen: false,
    priceUsd, promotionCutoff: new Date(Date.parse(startAt) - 7_200_000).toISOString(),
  };
};
const content = [item('c1', 'Wheel throwing basics', 3, '45.00', 0), item('c2', 'Pinch pots', 0, '35.00', 4), item('c3', 'Glazing workshop', 1, null, 9)];
const problem = (status, title) => [status, { type: 'about:blank', title, status }];
const API = {
  'GET /api/v1/auth/csrf': [204],
  'GET /api/v1/auth/me': problem(401, 'Unauthorized'),
  'POST /api/v1/auth/login': problem(401, 'Unauthorized'),
  'GET /api/v1/classes': [200, { content, page: { number: 0, size: 20, totalElements: 3, totalPages: 1 } }],
  'GET /api/v1/studio': [200, JSON.parse(await readFile(new URL('./studio.json', import.meta.url), 'utf8'))],
};

createServer(async (req, res) => {
  const path = new URL(req.url, 'http://x').pathname;
  if (path.startsWith('/api/')) {
    const [status, body] = API[`${req.method} ${path}`] ?? problem(404, 'Not stubbed');
    res.writeHead(status, { 'content-type': status < 400 ? 'application/json' : 'application/problem+json' });
    return res.end(body && JSON.stringify(body));
  }
  const file = join(ROOT, normalize(path));
  const target = extname(path) ? file : join(ROOT, 'index.html');
  try {
    const data = await readFile(target);
    res.writeHead(200, { 'content-type': TYPES[extname(target)] ?? 'application/octet-stream' });
    res.end(data);
  } catch {
    res.writeHead(404).end();
  }
}).listen(4300);
