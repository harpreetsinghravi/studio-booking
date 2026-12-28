/**
 * The icon font holds only the icons in use. A name that is not in it must not get as far as the page: the
 * compiler refuses it (IconName), and `scripts/icons/check-usage.mjs` covers what the compiler can't see.
 */
import {
  copyFileSync,
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { performCompilation, readConfiguration } from '@angular/compiler-cli';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { checkUsage } from '../scripts/icons/check-usage.mjs';
import { check, compare, inputsHash, pipArguments, typeSource } from '../scripts/icons/icons.mjs';

const ROOT = join(__dirname, '..');
/** The list of the probe app. `star` is not in it; nothing in the probes writes `zoom_in`. */
const LISTED = ['add', 'check', 'create', 'done', 'menu', 'warning', 'zoom_in'];

interface Probe {
  /** Members of the component class. */
  members?: string;
  template?: string;
  /** Source before the component. */
  before?: string;
  /** Source of the whole `template:` value, when it is not a plain string. */
  templateSource?: string;
  withoutDirective?: boolean;
}

const icon = (binding: string) => `<mat-icon [appIcon]="${binding}" />`;

/** Every one must fail: by the compiler, by the check, or both. */
const REFUSED: Record<string, [by: 'compiler' | 'check', probe: Probe]> = {
  'a getter': ['compiler', { members: `get icon() { return 'star'; }`, template: icon('icon') }],
  'an argument of a helper': [
    'compiler',
    {
      before: `const chip = (label: string, icon: IconName) => ({ label, icon });`,
      members: `readonly row = chip('Booked', 'star');`,
      template: icon('row.icon'),
    },
  ],
  'a helper that takes a string': [
    'check',
    { before: `export const chip = (icon: string) => ({ icon });`, template: icon(`'menu'`) },
  ],
  'a parameter default': [
    'compiler',
    { members: `pick(icon: IconName = 'star') { return icon; }`, template: icon('pick()') },
  ],
  'a typed map': ['compiler', { members: `readonly map = new Map<string, IconName>([['a', 'star']]);` }],
  'an untyped map': [
    'compiler',
    { members: `readonly map = new Map([['a', 'star']]);`, template: icon(`map.get('a')!`) },
  ],
  'a signal update': [
    'compiler',
    {
      members: `readonly icon = signal<IconName>('menu'); go() { this.icon.update(() => 'star'); }`,
      template: icon('icon()'),
    },
  ],
  'an argument in a template': [
    'compiler',
    { members: `iconFor(name: IconName) { return name; }`, template: icon(`iconFor('star')`) },
  ],
  '@let': ['compiler', { template: `@let icon = 'star'; ${icon('icon')}` }],
  'an object in a template': [
    'compiler',
    {
      before: `@Component({ selector: 'app-state', template: '' })
        export class State { readonly status = input<{ icon: IconName }>(); }`,
      template: `<app-state [status]="{ icon: 'star' }" />`,
    },
  ],
  'a template with a substitution': [
    'check',
    { before: `const NAME = 'star';`, templateSource: '`<mat-icon [appIcon]="\'${NAME}\'" />`' },
  ],
  'a static attribute of a component': [
    'compiler',
    {
      before: `@Component({ selector: 'app-state', template: '' })
        export class State { readonly icon = input<IconName>(); }`,
      template: `<app-state icon="star" />`,
    },
  ],
  'a signal of strings': ['check', { members: `readonly icon = signal('menu');`, template: icon(`'menu'`) }],
  'an input of strings': ['check', { members: `readonly icon = input<string>();` }],
  // A row of a mat-table is `any`: the compiler sees nothing of what is in it.
  'a name that reaches a template as any': ['check', { members: `readonly rows = [{ icon: 'star' }];` }],
  'a value of type any': ['check', { members: `readonly icon: IconName = 'menu'; rowIcon = JSON.parse('""');` }],
  'a write of a string': [
    'check',
    { members: `row: { icon?: unknown } = {}; go(x: string) { this.row.icon = x; }`, template: icon(`'menu'`) },
  ],
  'a cast': ['check', { members: `readonly glyph = 'star' as string as IconName;`, template: icon('glyph') }],
  'a cast to any in a template': ['check', { template: icon(`$any('star')`) }],
  'a type check turned off': ['check', { members: `// @ts-expect-error\n readonly glyph: IconName = 'star';` }],
  'text in an icon': ['check', { template: `<mat-icon>menu</mat-icon>` }],
  'interpolated text in an icon': ['check', { members: `x = 'star';`, template: `<mat-icon>{{ x }}</mat-icon>` }],
  'fontIcon bound': ['check', { members: `x = 'star';`, template: `<mat-icon [fontIcon]="x" />` }],
  'fontIcon written': ['check', { template: `<mat-icon fontIcon="menu" />` }],
  'fontIcon set in code': [
    'check',
    { members: `go(m: import('@angular/material/icon').MatIcon) { m.fontIcon = 'x'; }` },
  ],
  'the font by its class': ['check', { template: `<span class="material-symbols-outlined">star</span>` }],
  'the font class on the host': ['check', { members: `readonly cls = 'material-symbols-outlined';` }],
  'an icon without a name': ['check', { template: `<mat-icon />` }],
  'a binding without the directive': ['compiler', { template: icon(`'menu'`), withoutDirective: true }],
  'a fixed name that is not bound': ['check', { template: `<mat-icon appIcon="menu" />`, withoutDirective: true }],
};

const ACCEPTED: Probe = {
  before: `import {} from '@angular/material/stepper';
    interface Row { icon?: IconName }
    const DEFAULT_ICONS: Record<'a' | 'b', IconName> = { a: 'add', b: 'check' };
    const iconFor = (on: boolean): IconName => (on ? 'add' : 'check');`,
  members: `readonly icon = input<IconName>();
    readonly row: Row = { icon: 'menu' };
    readonly pick = computed(() => this.icon() ?? DEFAULT_ICONS.a);
    readonly on = iconFor(true);`,
  template: `${icon('pick()')} ${icon(`row.icon ?? 'menu'`)} <mat-icon svgIcon="logo" />`,
};

const source = (probe: Probe) => `
import { Component, computed, input, signal } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { AppIcon } from '../shared/ui/icon/app-icon';
import type { IconName } from '../shared/ui/icon/icon-name';
${probe.before ?? ''}
@Component({
  selector: 'app-probe',
  imports: [MatIconModule${probe.withoutDirective ? '' : ', AppIcon'}${probe.before?.includes('class State') ? ', State' : ''}],
  template: ${probe.templateSource ?? JSON.stringify(probe.template ?? '')},
})
export class Probe {
  ${probe.members ?? ''}
}
export const used = [computed, input, signal, AppIcon] as const;
export type Used = IconName;
`;

const fileOf = (name: string) => `src/app/probes/${name.replace(/\W+/g, '-')}.ts`;

describe('icon names that are not in the font', () => {
  let app: string;
  let problems: string[];
  let written: Set<string>;
  let compilerErrors: string[];

  beforeAll(() => {
    app = realpathSync(mkdtempSync(join(tmpdir(), 'icon-probes-')));
    symlinkSync(join(ROOT, 'node_modules'), join(app, 'node_modules'), 'junction');
    for (const file of ['package.json', 'tsconfig.json', 'tsconfig.app.json']) {
      copyFileSync(join(ROOT, file), join(app, file));
    }
    cpSync(join(ROOT, 'src/app/shared/ui/icon'), join(app, 'src/app/shared/ui/icon'), { recursive: true });
    writeFileSync(join(app, 'src/app/shared/ui/icon/icon-name.ts'), typeSource(LISTED));
    mkdirSync(join(app, 'src/app/probes'));
    for (const [name, [, probe]] of Object.entries(REFUSED)) writeFileSync(join(app, fileOf(name)), source(probe));
    writeFileSync(join(app, fileOf('accepted')), source(ACCEPTED));

    ({ problems, written } = checkUsage(app, LISTED));
    const config = readConfiguration(join(app, 'tsconfig.app.json'));
    compilerErrors = performCompilation({
      rootNames: config.rootNames,
      options: { ...config.options, noEmit: true },
      gatherDiagnostics: (program) => [...program.getTsSemanticDiagnostics(), ...program.getNgSemanticDiagnostics()],
      emitCallback: () => ({ diagnostics: [], emitSkipped: true, emittedFiles: [] }),
    }).diagnostics.map((d) => (d.file ? relative(app, d.file.fileName) : String(d.messageText)));
  }, 60_000);

  afterAll(() => rmSync(app, { recursive: true, force: true }));

  const refusedBy = (name: string) => ({
    compiler: compilerErrors.includes(fileOf(name)),
    check: problems.some((problem) => problem.startsWith(`${fileOf(name)}:`)),
  });

  it('accepts names that are in the font, however they are passed', () => {
    expect(refusedBy('accepted')).toEqual({ compiler: false, check: false });
    expect(compilerErrors.filter((file) => !file.startsWith('src/app/probes/'))).toEqual([]);
  });

  // A declaration typed IconName can hold any listed name; that says nothing about which ones the app draws.
  it('does not count a name as used because something is typed IconName', () => {
    expect([written.has('menu'), written.has('zoom_in')]).toEqual([true, false]);
  });

  it.each([
    ['an argument', `<p>{{ iconFor('zoom_in') }}</p>`, true],
    ['a @let of any name', `@let glyph = 'zoom_in';<p>{{ glyph }}</p>`, true],
    ['a @for over names', `@for (i of ['zoom_in']; track i) {<p>{{ i }}</p>}`, true],
    ['a map', `<p>{{ { a: 'zoom_in' }['a'] }}</p>`, true],
    ['a @switch case with an icon', `@switch (a) { @case (1) {<x [b]="'zoom_in'" />} }`, true],
    ['an event', `<button (click)="show('zoom_in')"></button>`, true],
    ['only a comparison', `@if (icon === 'zoom_in') {<p>x</p>}`, false],
    ['only plain text', `<p title="zoom_in">zoom_in</p>`, false],
  ])(
    'counts a listed name in a template as used: %s',
    (_, template, used) => {
      const file = join(app, 'src/app/probes/written.html');
      writeFileSync(file, template);
      try {
        expect(checkUsage(app, LISTED).written.has('zoom_in')).toBe(used);
      } finally {
        rmSync(file);
      }
    },
    30_000,
  );

  it.each(Object.entries(REFUSED))('refuses %s', (name, [by]) => {
    expect(refusedBy(name)[by]).toBe(true);
  });

  it('refuses the font used from a style sheet', () => {
    const file = join(app, 'src/app/probes/x.scss');
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, `.x::before { font-family: 'Material Symbols Outlined'; content: 'star'; }`);
    expect(checkUsage(app, LISTED).problems.some((p) => p.startsWith('src/app/probes/x.scss:'))).toBe(true);
    rmSync(file);
  }, 30_000);
});

describe('the committed font', () => {
  const manifest = JSON.parse(readFileSync(join(ROOT, 'src/styles/icons/icons.json'), 'utf8')) as {
    source: string;
    sha256: string;
    inputs: string;
    icons: string[];
  };
  const actual = {
    source: manifest.source,
    sha256: manifest.sha256,
    inputs: manifest.inputs,
    type: typeSource(manifest.icons),
  };
  const usage = { problems: [], written: new Set(manifest.icons) };

  it('belongs to the list, and every listed icon is used', () => {
    expect(check()).toEqual({ errors: [], unused: [] });
  }, 30_000);

  it('fails when a name was added to the list by hand or in a merge', () => {
    const icons = [...manifest.icons, 'not_in_the_app'];
    const changed = { ...actual, inputs: inputsHash(icons), type: typeSource(icons) };
    expect(compare(usage, { ...manifest, icons }, changed).errors).toEqual([
      'The icon font was not made from this list of icons, subset.py and requirements.txt',
    ]);
  });

  it('counts the script and the pinned packages as part of what made it', () => {
    const made = inputsHash(manifest.icons, 'script', 'pins');
    expect(inputsHash(manifest.icons, 'script 2', 'pins')).not.toBe(made);
    expect(inputsHash(manifest.icons, 'script', 'pins 2')).not.toBe(made);
    expect(inputsHash(manifest.icons)).toBe(manifest.inputs);
  });

  it('fails on another font, source version or type', () => {
    const other = { source: 'x', sha256: 'x', inputs: manifest.inputs, type: typeSource(['menu']) };
    expect(compare(usage, manifest, other).errors).toHaveLength(3);
  });

  it('reports a listed icon that nothing uses any more', () => {
    const rest = new Set(manifest.icons.filter((name) => name !== 'menu'));
    expect(compare({ problems: [], written: rest }, manifest, actual).unused).toEqual(['menu']);
    // Over a real app: a name that is listed and written nowhere.
    expect(checkUsage(ROOT, [...manifest.icons, 'not_in_the_app']).written.has('not_in_the_app')).toBe(false);
  }, 30_000);

  it('is made with packages whose hashes pip checks', () => {
    const requirements = readFileSync(join(ROOT, 'scripts/icons/requirements.txt'), 'utf8');
    const lines = requirements.replace(/\\\n\s*/g, '').split('\n');
    const pins = lines.filter((line) => line && !line.startsWith('#'));
    expect(pins).toHaveLength(2);
    for (const pin of pins) expect(pin).toMatch(/^\S+==\S+( +--hash=sha256:[0-9a-f]{64})+$/);
    expect(pipArguments('r')).toEqual(expect.arrayContaining(['--require-hashes', '--only-binary=:all:']));
  });
});
