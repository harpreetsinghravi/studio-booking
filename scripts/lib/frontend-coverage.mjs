// G3: stores and services carry the logic, so they need ≥ N% line coverage (default 80), stricter than the
// 70% overall threshold the test runner enforces. Reads frontend/coverage/frontend/coverage-summary.json.
import { readFileSync } from 'node:fs';
import { relative, resolve } from 'node:path';

const minimum = Number(process.argv[2] ?? 80);
const summaryFile = resolve('frontend/coverage/frontend/coverage-summary.json');
const summary = JSON.parse(readFileSync(summaryFile, 'utf8'));
const pattern = /(-store|\.service|notifier|api-error|error-interceptor)\.ts$/;

const rows = Object.entries(summary)
  .filter(([file]) => file !== 'total' && pattern.test(file))
  .map(([file, metrics]) => ({ file: relative(resolve('frontend'), file), lines: metrics.lines.pct }));

if (rows.length === 0) {
  console.error(`no store/service files found in ${summaryFile}`);
  process.exit(1);
}
let failed = false;
for (const row of rows) {
  const ok = row.lines >= minimum;
  failed ||= !ok;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${row.lines.toFixed(1).padStart(5)}%  ${row.file}`);
}
process.exit(failed ? 1 : 0);
