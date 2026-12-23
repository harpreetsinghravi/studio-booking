// Trial only: patches the error summary before the build, to hear which markup NVDA reads in full.
import { readFileSync, writeFileSync } from 'node:fs';
const file = '../frontend/src/app/shared/ui/error-summary/error-summary.ts';
const plain = `            {{ item.message }}\n          }`;
let source = readFileSync(file, 'utf8');
const swap = (a, b) => { if (source.split(a).length !== 2) throw new Error(`not found once: ${a}`); source = source.replace(a, b); };
if (process.argv[2] === 'paragraph') swap(plain, `            <p style="display: inline">{{ item.message }}</p>\n          }`);
if (process.argv[2] === 'described') {
  swap(`'aria-labelledby': 'error-summary-title' }`, `'aria-labelledby': 'error-summary-title', 'aria-describedby': 'error-summary-list' }`);
  swap(`<ul class="list">`, `<ul class="list" id="error-summary-list">`);
}
writeFileSync(file, source);
