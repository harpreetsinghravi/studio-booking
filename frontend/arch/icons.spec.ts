/**
 * The icon font holds only the icons in use (OI-H2): the build and this test fail when one in use is missing.
 */
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { findIcons, readSources } from '../scripts/icons/find-icons.mjs';
import { check, compare } from '../scripts/icons/icons.mjs';

const used = (sources: Record<string, string>) => {
  const { icons, problems } = findIcons(sources);
  return { names: [...icons.keys()].sort(), problems };
};
const template = (html: string) => used({ 'a.html': html });
const code = (ts: string) => used({ 'a.ts': ts });

describe('icons in use', () => {
  it('has every icon of the app in the committed font', () => {
    expect(check()).toEqual({ errors: [], unused: [] });
  });

  it('fails when an icon in use is not in the font', () => {
    const app = findIcons(readSources(join(__dirname, '..', 'src')));
    const manifest = { source: 's', sha256: 'h', icons: [...app.icons.keys()].filter((name) => name !== 'menu') };
    expect(compare(app, manifest, manifest).errors).toEqual([
      'app/core/layout/office-shell.html: the icon "menu" is not in the icon font',
    ]);
  });

  it('fails when the font is not the one the list was written for, or another version is installed', () => {
    const manifest = { source: 'material-symbols@1.0.0', sha256: 'a', icons: [] };
    const none = findIcons({});
    expect(compare(none, manifest, { source: 'material-symbols@1.1.0', sha256: 'b' }).errors).toHaveLength(2);
  });

  it.each([
    ['a static attribute', '<mat-icon fontIcon="menu" />', ['menu']],
    ['an input of a component', '<app-chip icon="close" />', ['close']],
    ['both branches of a binding', `<mat-icon [fontIcon]="on() ? 'add' : 'remove'" />`, ['add', 'remove']],
    ['a fallback', `<app-chip [icon]="row.icon ?? 'help'" />`, ['help']],
    ['the text of an icon', '<mat-icon>home</mat-icon>', ['home']],
    ['an icon inside control flow', '@if (x) { <mat-icon fontIcon="done" /> }', ['done']],
    ['text interpolated into an icon', `<mat-icon>{{ x ? 'add' : 'star' }}</mat-icon>`, ['add', 'star']],
    ['values made elsewhere, which the code scan reads', '<mat-icon matListItemIcon [fontIcon]="item.icon" />', []],
    ['a call named for icons', '<app-chip [icon]="statusOf(a).icon" [fontIcon]="iconFor(a)" />', []],
    ['an SVG icon, which needs no font', '<mat-icon svgIcon="logo" />', []],
  ])('reads %s', (_, html, names) => {
    expect(template(html)).toEqual({ names, problems: [] });
  });

  it.each([
    ['a property', `const items = [{ icon: 'event' }];`, ['event']],
    ['a map of icons', `const DEFAULT_ICONS = { a: 'info', b: 'block' };`, ['block', 'info']],
    ['a computed signal', `class A { icon = computed(() => (this.x() ? 'add' : 'remove')); }`, ['add', 'remove']],
    ['a function', `function iconFor(x) { if (x) return 'check'; return 'error'; }`, ['check', 'error']],
    ['a write', `this.icon.set('group'); this.menuIcon = 'menu';`, ['group', 'menu']],
    ['an inline template', `@Component({ template: '<mat-icon fontIcon="warning" />' }) class A {}`, ['warning']],
    ['what Material draws itself', `import {} from '@angular/material/stepper';`, ['create', 'done', 'warning']],
    ['inputs without a default', `class A { icon = input<string>(); x = input.required<IconName>(); }`, []],
  ])('reads %s', (_, ts, names) => {
    expect(code(ts)).toEqual({ names, problems: [] });
  });

  it.each([
    ['a template value from a name that does not say icon', '<mat-icon [fontIcon]="name()" />'],
    ['a pipe', '<mat-icon [fontIcon]="x | glyph" />'],
  ])('reports %s rather than guess', (_, html) => {
    expect(template(html).problems).toHaveLength(1);
  });

  it.each([
    ['a value taken from elsewhere', `const x = { icon: glyph };`],
    ['a built string', 'const icon = `add_${x}`;'],
    ['a call of another name', `const icon = pick();`],
    ['something that is not a name', `const icon = 'Home';`],
  ])('reports %s in code', (_, ts) => {
    expect(code(ts).problems).toHaveLength(1);
  });
});
