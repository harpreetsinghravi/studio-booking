// Gate helper: a database migration that drops something, deletes or rewrites data needs the owner's X-db-destructive
// approval, and the approval has to name the migration (docs/architecture/database-architecture.md). Pilot, PD-44: a
// builder added an unplanned DROP CONSTRAINT and two reviews passed it.
//
// Usage: node scripts/lib/destructive-migrations.mjs [migrations dir]     exit 1 when an approval is missing
// Every migration is checked, not only new ones: that needs no git history, and an approved one stays approved.
// It reads words, it is no SQL parser: when in doubt it asks for the approval. Function bodies don't count (they run
// later), DO blocks do, with the strings they may execute. Dropping a view, function or trigger is not reported.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { basename, join } from 'node:path';

const WORDS = [
  [
    /\bdrop\s+(table|schema|sequence|type|domain|database|extension|materialized\s+view|index|owned)\b/,
    (m) => `drop ${m[1]}`,
  ],
  [/\bdrop\s+(column|constraint)\b/, (m) => `drop ${m[1]}`],
  // In "alter table t drop old_name" the word "column" may be left out.
  [
    /\balter\s+table\b[^;]*?\bdrop\s+(?!column\b|constraint\b|not\s+null\b|default\b|expression\b|identity\b)\w+/,
    () => 'drop column',
  ],
  [/\btruncate\b(?!\s+(on|or)\b)/, () => 'truncate'],
  [/\bdelete\s+from\b/, () => 'delete'],
  [/\bmerge\s+into\b/, () => 'merge'],
  // Not "on update cascade", "before insert or update of a", "for update", "for no key update".
  [/(?<!\b(?:on|before|after|or|for|key|of)\s+)\bupdate\s+(?!on\b|of\b|or\b)\w/, () => 'update of existing rows'],
  [/\balter\s+(?:column\s+)?\w+\s+(?:set\s+data\s+)?type\s+(?!set\b|drop\b)\w/, () => 'change of a column type'],
];

/** One pass from left to right, so that a comment sign in a string, or a quote in a comment, is not taken for one. */
const TOKEN =
  /--[^\n]*|\/\*[\s\S]*?\*\/|\be'(?:[^'\\]|\\[\s\S]|'')*'|'(?:[^']|'')*'|"(?:[^"]|"")*"|\$([a-z_]\w*)?\$[\s\S]*?\$\1\$/gi;

/** `run`: the SQL is the body of a DO block, whose strings may be executed: they are read too. */
function plain(sql, run = false) {
  return sql.replace(TOKEN, (token, _tag, offset) => {
    if (token.startsWith('--') || token.startsWith('/*')) return ' ';
    if (token.startsWith('"')) return 'quoted_name';
    const isDo = token.startsWith('$') && /\bdo\s+(language\s+\w+\s+)?$/i.test(sql.slice(0, offset));
    if (!run && !isDo) return " '' ";
    const content = token.startsWith('$')
      ? token.replace(/^\$\w*\$|\$\w*\$$/g, '')
      : token.replace(/^e?'|'$/gi, '').replaceAll("''", "'");
    // The placeholders of format(), and what is joined on after the string, stand for a name.
    return ` ${plain(content.replace(/%(\d+\$)?[Is]/g, 'x'), true)} ${isDo ? ';' : 'x'} `;
  });
}

/** What in this SQL can lose data or a rule, in words; empty when nothing does. */
export function destructive(sql) {
  const code = plain(sql).toLowerCase().replace(/\s+/g, ' ');
  const found = WORDS.flatMap(([pattern, say]) => {
    const match = pattern.exec(code);
    return match ? [say(match)] : [];
  });
  return [...new Set(found)];
}

const escaped = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** The file by its whole name, or with the version left out as "...__name". */
function names(text, file) {
  const stem = basename(file, '.sql');
  const name = stem.replace(/^[^_]*(?=__)/, '');
  return new RegExp(`(?<!\\w)${escaped(stem)}(?!\\w)|(?:\\.\\.\\.|…)${escaped(name)}(?!\\w)`).test(text);
}

/** The newest decision that names the migration counts: `current`, then the history from its end. */
export function approves(record, file) {
  const decisions = record.split(/^(?=[ ]{0,4}(?:- )?decision:)/m).slice(1);
  const [current, ...history] = decisions;
  const newest = [current, ...history.reverse()].find((part) => part && names(part, file));
  return !!newest && /^\s*(?:- )?decision:\s*["']?approve/.test(newest);
}

export function missingApprovals(files, record) {
  return files
    .map(({ file, sql }) => ({ file, found: destructive(sql) }))
    .filter(({ file, found }) => found.length > 0 && !approves(record, file));
}

if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) {
  const dir = process.argv[2] ?? 'backend/src/main/resources/db/migration';
  const approval = '.factory/approvals/X-db-destructive.yaml';
  const all = existsSync(dir) ? readdirSync(dir, { recursive: true }) : [];
  const files = all.filter((file) => /\.sql$/i.test(file)).sort();
  const missing = missingApprovals(
    files.map((file) => ({ file, sql: readFileSync(join(dir, file), 'utf8') })),
    existsSync(approval) ? readFileSync(approval, 'utf8') : '',
  );
  for (const { file, found } of missing) {
    console.error(
      `Error: ${file}: ${found.join(', ')}. Needs an X-db-destructive approval whose note names this file.`,
    );
  }
  if (missing.length > 0) process.exit(1);
  console.log(`${files.length} migrations: nothing destructive without its approval`);
}
