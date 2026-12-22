// Gate preflight: the running Node.js satisfies the app's package.json "engines.node" range.
// Without it a wrong Node (e.g. a system install shadowing nvm) fails several later checks with tool-specific
// messages (the Angular CLI refuses Node < 24.15); this reports it once, first, with the fix.
// Supported range syntax: alternatives joined by "||", each "^x.y.z", ">=x.y.z", "x", "x.y" or "x.y.z".
// Anything else is reported as unsupported rather than guessed. Usage: node node-engines.mjs <package.json>
import { readFileSync } from 'node:fs';

const parse = (v) => v.split('.').map((n) => Number(n));
const cmp = (a, b) => {
  for (let i = 0; i < 3; i++) if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) - (b[i] ?? 0);
  return 0;
};

function matches(version, part) {
  const v = parse(version);
  let m;
  if ((m = /^\^(\d+)\.(\d+)\.(\d+)$/.exec(part))) return v[0] === Number(m[1]) && cmp(v, parse(part.slice(1))) >= 0;
  if ((m = /^>=\s*(\d+(\.\d+){0,2})$/.exec(part))) return cmp(v, parse(m[1])) >= 0;
  if ((m = /^(\d+(\.\d+){0,2})$/.exec(part))) return parse(m[1]).every((n, i) => v[i] === n);
  throw new Error(`unsupported engines range part '${part}' (supported: ^x.y.z, >=x.y.z, x[.y[.z]])`);
}

export function satisfies(version, range) {
  return range
    .split('||')
    .map((p) => p.trim())
    .some((part) => matches(version, part));
}

function cli(file) {
  const range = JSON.parse(readFileSync(file, 'utf8')).engines?.node;
  if (!range) {
    console.log(`${file} declares no engines.node; nothing to check`);
    return;
  }
  const version = process.versions.node;
  if (satisfies(version, range)) {
    console.log(`Node ${version} (${process.execPath}) satisfies ${range}`);
    return;
  }
  console.log(`Error: Node ${version} at ${process.execPath} does not satisfy engines.node "${range}" in ${file}.`);
  console.log(
    'Fix: select the pinned version (nvm use, reads .nvmrc) or put a matching node first on PATH, then re-run.',
  );
  process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) {
  try {
    cli(process.argv[2]);
  } catch (e) {
    console.log(`Error: ${e.message}`);
    process.exitCode = 1;
  }
}
