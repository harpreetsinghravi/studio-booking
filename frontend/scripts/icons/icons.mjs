// The icon font that is delivered holds only the icons listed in src/styles/icons/icons.json ("icons").
//   node scripts/icons/icons.mjs check      part of the build: fails when the font, the type made from the list and the
//                                           list don't belong together, or the app gets around the type
//   node scripts/icons/icons.mjs generate   `npm run icons`, after editing the list: font and type (needs Python 3)
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkUsage } from './check-usage.mjs';

const ROOT = resolve(fileURLToPath(import.meta.url), '../../..');
export const FONT = join(ROOT, 'src/styles/icons/material-symbols-subset.woff2');
export const MANIFEST = join(ROOT, 'src/styles/icons/icons.json');
export const TYPE_FILE = join(ROOT, 'src/app/shared/ui/icon/icon-name.ts');
const REQUIREMENTS = join(ROOT, 'scripts/icons/requirements.txt');
const SUBSET = join(ROOT, 'scripts/icons/subset.py');
const PACKAGE = join(ROOT, 'node_modules/material-symbols');

export const installedSource = () =>
  `material-symbols@${JSON.parse(readFileSync(join(PACKAGE, 'package.json'), 'utf8')).version}`;
export const sha256 = (path) => createHash('sha256').update(readFileSync(path)).digest('hex');

/** Everything besides the source font that decides what is in the made one. */
export function inputsHash(icons, script = readFileSync(SUBSET, 'utf8'), pins = readFileSync(REQUIREMENTS, 'utf8')) {
  const text = [icons.join(' '), script, pins].join('\0').replaceAll('\r\n', '\n');
  return createHash('sha256').update(text).digest('hex');
}

export const typeSource = (icons) =>
  `// Made by \`npm run icons\` from src/styles/icons/icons.json. Do not edit: add or remove names there.
/** The icons in the delivered font. */
// prettier-ignore
export type IconName =
${icons.map((icon) => `  | '${icon}'`).join('\n')};
`;

/**
 * What is wrong between the list, what was made from it and the app. `errors` fail the build.
 * @param {ReturnType<typeof checkUsage>} usage
 * @param {{ source: string, sha256: string, inputs: string, icons: string[] }} manifest
 * @param {{ source: string, sha256: string, inputs: string, type: string }} actual
 */
export function compare(usage, manifest, actual) {
  const errors = [...new Set(usage.problems)];
  if (manifest.source !== actual.source) {
    errors.push(`The icon font was made from ${manifest.source}; ${actual.source} is installed`);
  }
  if (manifest.sha256 !== actual.sha256) errors.push('The icon font does not match icons.json');
  if (manifest.inputs !== actual.inputs) {
    errors.push('The icon font was not made from this list of icons, subset.py and requirements.txt');
  }
  if (typeSource(manifest.icons) !== actual.type.replaceAll('\r\n', '\n')) {
    errors.push('icon-name.ts does not match icons.json');
  }
  const unused = manifest.icons.filter((name) => !usage.written.has(name));
  return { errors, unused };
}

const readManifest = () => JSON.parse(readFileSync(MANIFEST, 'utf8'));

export function check() {
  const manifest = readManifest();
  return compare(checkUsage(ROOT, manifest.icons), manifest, {
    source: installedSource(),
    sha256: sha256(FONT),
    inputs: inputsHash(manifest.icons),
    type: readFileSync(TYPE_FILE, 'utf8'),
  });
}

/** fontTools in a virtual environment of its own, at the versions and hashes in requirements.txt. */
function python() {
  const venv = join(ROOT, 'node_modules/.cache/icons-venv');
  const bin = join(venv, process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python');
  const stamp = join(venv, 'requirements.sha256');
  if (!existsSync(stamp) || readFileSync(stamp, 'utf8') !== sha256(REQUIREMENTS)) {
    // From nothing: pip does not check the hash of a package that is already installed.
    rmSync(venv, { recursive: true, force: true });
    execFileSync('python3', ['-m', 'venv', venv], { stdio: 'inherit' });
    execFileSync(bin, ['-m', 'pip', ...pipArguments(REQUIREMENTS)], { stdio: 'inherit' });
    writeFileSync(stamp, sha256(REQUIREMENTS));
  }
  return bin;
}

/** Only ready-made wheels whose hashes are listed: nothing is built, nothing unlisted is fetched. */
export const pipArguments = (requirements) => [
  'install',
  '--quiet',
  '--disable-pip-version-check',
  '--require-hashes',
  '--only-binary=:all:',
  '-r',
  requirements,
];

function generate() {
  const icons = [...new Set(readManifest().icons)].sort();
  const invalid = icons.filter((name) => !/^[a-z0-9_]+$/.test(name));
  if (invalid.length > 0) throw new Error(`Not an icon name: ${invalid.join(', ')}`);
  const source = join(PACKAGE, 'material-symbols-outlined.woff2');
  execFileSync(python(), [SUBSET, source, FONT, ...icons], { stdio: 'inherit' });
  writeFileSync(TYPE_FILE, typeSource(icons));
  const manifest = { source: installedSource(), sha256: sha256(FONT), inputs: inputsHash(icons), icons };
  writeFileSync(MANIFEST, `${JSON.stringify(manifest, null, 2)}\n`);
  console.log(`Icon font: ${icons.length} icons, ${readFileSync(FONT).length} bytes`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv[2] === 'generate') generate();
  else {
    const { errors, unused } = check();
    for (const name of unused)
      console.warn(`Note: the icon "${name}" is in the icon font but not used; remove it from icons.json.`);
    if (errors.length > 0) {
      console.error(`${errors.join('\n')}\nRun \`npm run icons\` in frontend/ and commit the result.`);
      process.exit(1);
    }
  }
}
