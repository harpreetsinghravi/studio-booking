// The icon font that is delivered holds only the icons in use.
//   node scripts/icons/icons.mjs check      part of the build: fails when an icon in use is not in the committed font
//   node scripts/icons/icons.mjs generate   `npm run icons`: makes the font again (needs Python 3)
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { findIcons, readSources } from './find-icons.mjs';

const ROOT = resolve(fileURLToPath(import.meta.url), '../../..');
export const FONT = join(ROOT, 'src/styles/icons/material-symbols-subset.woff2');
export const MANIFEST = join(ROOT, 'src/styles/icons/icons.json');
const PACKAGE = join(ROOT, 'node_modules/material-symbols');

export const installedSource = () =>
  `material-symbols@${JSON.parse(readFileSync(join(PACKAGE, 'package.json'), 'utf8')).version}`;
export const sha256 = (path) => createHash('sha256').update(readFileSync(path)).digest('hex');

/**
 * What is wrong between the icons in use and the committed font. `errors` fail the build.
 * @param {ReturnType<typeof findIcons>} used
 * @param {{ source: string, sha256: string, icons: string[] }} manifest
 */
export function compare(used, manifest, actual) {
  const errors = [...used.problems];
  for (const [name, file] of used.icons) {
    if (!manifest.icons.includes(name)) errors.push(`${file}: the icon "${name}" is not in the icon font`);
  }
  if (manifest.source !== actual.source) {
    errors.push(`The icon font was made from ${manifest.source}; ${actual.source} is installed`);
  }
  if (manifest.sha256 !== actual.sha256) errors.push('The icon font does not match icons.json');
  const unused = manifest.icons.filter((name) => !used.icons.has(name));
  return { errors, unused };
}

export function check() {
  const manifest = JSON.parse(readFileSync(MANIFEST, 'utf8'));
  return compare(findIcons(readSources(join(ROOT, 'src'))), manifest, {
    source: installedSource(),
    sha256: sha256(FONT),
  });
}

/** fontTools in a virtual environment of its own, at the versions in requirements.txt. */
function python() {
  const venv = join(ROOT, 'node_modules/.cache/icons-venv');
  const bin = join(venv, process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python');
  const requirements = join(ROOT, 'scripts/icons/requirements.txt');
  const stamp = join(venv, 'requirements.sha256');
  if (!existsSync(stamp) || readFileSync(stamp, 'utf8') !== sha256(requirements)) {
    execFileSync('python3', ['-m', 'venv', venv], { stdio: 'inherit' });
    execFileSync(bin, ['-m', 'pip', 'install', '--quiet', '--disable-pip-version-check', '-r', requirements], {
      stdio: 'inherit',
    });
    writeFileSync(stamp, sha256(requirements));
  }
  return bin;
}

function generate() {
  const used = findIcons(readSources(join(ROOT, 'src')));
  if (used.problems.length > 0) throw new Error(used.problems.join('\n'));
  const icons = [...used.icons.keys()].sort();
  const source = join(PACKAGE, 'material-symbols-outlined.woff2');
  execFileSync(python(), [join(ROOT, 'scripts/icons/subset.py'), source, FONT, ...icons], { stdio: 'inherit' });
  const manifest = { source: installedSource(), sha256: sha256(FONT), icons };
  writeFileSync(MANIFEST, `${JSON.stringify(manifest, null, 2)}\n`);
  console.log(`Icon font: ${icons.length} icons, ${readFileSync(FONT).length} bytes`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv[2] === 'generate') generate();
  else {
    const { errors, unused } = check();
    for (const name of unused) console.warn(`Note: the icon "${name}" is in the icon font but not used.`);
    if (errors.length > 0) {
      console.error(`${errors.join('\n')}\nRun \`npm run icons\` in frontend/ and commit the result.`);
      process.exit(1);
    }
  }
}
