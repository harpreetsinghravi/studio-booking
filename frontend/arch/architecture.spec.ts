/**
 * Architecture rules as executable tests (angular-expertise architecture.md §2–§4; Steyer, "architecture as executable contract").
 * Dependency-free: parses import specifiers and resolves relative paths. Violations print "source -> target".
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, normalize, relative, sep } from 'node:path';
import { describe, expect, it } from 'vitest';

const APP = normalize(join(__dirname, '..', 'src', 'app'));

function listTs(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return listTs(path);
    return name.endsWith('.ts') && !name.endsWith('.spec.ts') ? [path] : [];
  });
}

interface Edge {
  from: string;
  to: string;
  names: string;
  typeOnly: boolean;
}

const files = listTs(APP).filter((file) => !file.startsWith(join(APP, 'api') + sep));
const edges: Edge[] = files.flatMap((file) => {
  const source = readFileSync(file, 'utf8');
  return [...source.matchAll(/import\s+(type\s+)?([\s\S]*?)\s+from\s+'([^']+)'/g)]
    .filter(([, , , spec]) => spec.startsWith('.'))
    .map(([, typeKeyword, names, spec]) => ({
      typeOnly: !!typeKeyword || isTypeOnly(names),
      from: relative(APP, file).split(sep).join('/'),
      to: relative(APP, normalize(join(dirname(file), spec)))
        .split(sep)
        .join('/'),
      names,
    }));
});

const featureOf = (path: string) => (path.startsWith('features/') ? path.split('/')[1] : undefined);
const show = (violations: Edge[]) => violations.map((e) => `${e.from} -> ${e.to}`);

describe('architecture', () => {
  it('found the source files', () => {
    expect(files.length).toBeGreaterThan(10);
  });

  it('features never import other features', () => {
    const violations = edges.filter(
      (e) => featureOf(e.from) && featureOf(e.to) && featureOf(e.from) !== featureOf(e.to),
    );
    expect(show(violations)).toEqual([]);
  });

  it('shared code never depends on core or features', () => {
    const violations = edges.filter(
      (e) => e.from.startsWith('shared/') && (e.to.startsWith('core/') || e.to.startsWith('features/')),
    );
    expect(show(violations)).toEqual([]);
  });

  it('core never depends on features', () => {
    const violations = edges.filter((e) => e.from.startsWith('core/') && e.to.startsWith('features/'));
    expect(show(violations)).toEqual([]);
  });

  it('only stores (and core http/auth plumbing) call the generated API; others may import types only', () => {
    const allowed = (from: string) =>
      from.endsWith('-store.ts') || from.startsWith('core/http/') || from === 'app.config.ts';
    const violations = edges.filter((e) => e.to.startsWith('api') && !allowed(e.from) && !e.typeOnly);
    expect(show(violations)).toEqual([]);
  });

  it('pages and dumb components never import another feature store; components/ never inject stores', () => {
    const violations = edges.filter((e) => e.from.includes('/components/') && e.to.endsWith('-store'));
    expect(show(violations)).toEqual([]);
  });

  it('stores never import other stores', () => {
    const violations = edges.filter((e) => e.from.endsWith('-store.ts') && e.to.endsWith('-store'));
    expect(show(violations)).toEqual([]);
  });

  it('httpResource wrappers are used only for GET operations (ADR-010)', () => {
    const generated = readFileSync(join(APP, 'api', '@angular', 'common.gen.ts'), 'utf8');
    const getResources = new Set(
      [...generated.matchAll(/export const (\w+)Request\b[\s\S]*?method: '(\w+)'/g)]
        .filter(([, , method]) => method === 'GET')
        .map(([, name]) => `${name}Resource`),
    );
    const used = edges
      .filter((e) => e.to.endsWith('@angular/common.gen'))
      .flatMap((e) =>
        e.names
          .replace(/[{}]/g, '')
          .split(',')
          .map((n) => ({ ...e, names: n.trim() })),
      );
    const violations = used.filter((e) => e.names && !getResources.has(e.names));
    expect(violations.map((e) => `${e.from} uses ${e.names}`)).toEqual([]);
  });
});

function isTypeOnly(names: string): boolean {
  const inner = names
    .replace(/[{}]/g, '')
    .split(',')
    .map((n) => n.trim())
    .filter(Boolean);
  return inner.length > 0 && inner.every((n) => n.startsWith('type '));
}
