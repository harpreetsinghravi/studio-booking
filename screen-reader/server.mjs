// Serves the production build with the fixed API answers of stubs.mjs.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { notStubbed, stubs } from './stubs.mjs';

const ROOT = process.env.APP_DIST ?? '../frontend/dist/frontend/browser';
const TYPES = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.json': 'application/json',
};

createServer(async (request, response) => {
  const path = new URL(request.url, 'http://localhost').pathname;
  if (path.startsWith('/api/')) {
    const [status, body] = stubs[`${request.method} ${path}`] ?? notStubbed;
    response.writeHead(status, { 'content-type': status < 400 ? 'application/json' : 'application/problem+json' });
    response.end(body && JSON.stringify(body));
    return;
  }
  const file = extname(path) ? join(ROOT, normalize(path)) : join(ROOT, 'index.html');
  try {
    const data = await readFile(file);
    response.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' });
    response.end(data);
  } catch {
    response.writeHead(404).end();
  }
}).listen(4300, '127.0.0.1');
