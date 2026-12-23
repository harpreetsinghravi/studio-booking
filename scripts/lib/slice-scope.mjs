// Cumulative slice scope (quality-gates.md §2b). The full contract and every story are designed and approved at A2,
// so before the last increment the slice/pr gates must only require what has been built. This module parses and
// validates docs/design/slice-scope.yaml and resolves the cumulative scope up to the current increment.
// Used by traceability.mjs (G7) and, through a generated text file, by ContractConformanceIT (G5-runtime).
//
//   node scripts/lib/slice-scope.mjs resolve [--out <file>]   validate + print the "scope:" line; exit 1 on any problem
//
// Inputs: GATE_SCOPE=on|off (gate.sh sets it: on for slice/pr/merge, off for release), the scope file, the current
// increment (GATE_INCREMENT, else `increment:` in .factory/state.yaml; absent = foundation, nothing in scope yet).
// File format (block or inline lists; `current` is NOT in this file, it lives in .factory/state.yaml):
//   increments:
//     0a: { stories: [US-01], acs: [AC-01.1], operations: [login] }
//     0b:
//       stories: [US-06]
//       acs: [AC-06.1, AC-06.2]
//       operations: [requestPasswordReset]
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const SCOPE_FILE = 'docs/design/slice-scope.yaml';
export const STORIES_FILE = 'docs/spec/04-user-stories.md';
export const CONTRACT_FILE = 'docs/design/api/openapi.yaml';
const FIELDS = ['stories', 'acs', 'operations'];
const ID_PATTERNS = { stories: /^US-\d+$/, acs: /^AC-\d+\.\d+$/, operations: /^[A-Za-z_][\w.-]*$/ };

const stripComment = (line) => line.replace(/(^|\s)#.*$/, '');
const unquote = (s) => s.trim().replace(/^(["'])(.*)\1$/, '$2');
const splitList = (s) => s.split(',').map(unquote).filter(Boolean);

/** Parses the scope file text. Returns { increments: [{id, stories, acs, operations}], errors: [] }. Never throws. */
export function parseScope(text) {
  const errors = [];
  const increments = [];
  const lines = text.split('\n').map(stripComment);
  const top = lines.findIndex((l) => /^increments\s*:\s*$/.test(l));
  for (const l of lines)
    if (/^current\s*:/.test(l))
      errors.push(
        '`current` must not be in the scope file: the current increment lives in .factory/state.yaml (increment) so this file stays immutable after A2',
      );
    else if (/^\S/.test(l) && l.trim() && !/^increments\s*:/.test(l))
      errors.push(`unexpected top-level line "${l.trim()}" (only \`increments:\` is allowed)`);
  if (top < 0) return { increments, errors: [...errors, '`increments:` mapping not found'] };

  const body = lines.slice(top + 1).filter((l) => l.trim() !== '');
  if (body.length === 0) return { increments, errors: [...errors, '`increments:` is empty'] };
  const indent = body[0].match(/^\s*/)[0].length;
  const chunks = [];
  for (const line of body) {
    if (line.match(/^\s*/)[0].length === indent && /^\s*("[^"]+"|'[^']+'|[\w.-]+)\s*:/.test(line)) chunks.push([line]);
    else if (chunks.length === 0) errors.push(`cannot parse "${line.trim()}"`);
    else chunks.at(-1).push(line);
  }
  const seen = new Set();
  for (const chunk of chunks) {
    const head = chunk[0].trim().match(/^("[^"]+"|'[^']+'|[\w.-]+)\s*:(.*)$/);
    const id = unquote(head[1]);
    const text = [head[2], ...chunk.slice(1)].join('\n');
    if (seen.has(id)) errors.push(`increment "${id}" is defined twice`);
    seen.add(id);
    const inc = { id, stories: [], acs: [], operations: [] };
    const outsideLists = text.replace(/\[[^\]]*\]/g, ' ');
    for (const key of outsideLists.matchAll(/(?:^|[\s{,])([A-Za-z_]\w*)\s*:/g))
      if (!FIELDS.includes(key[1]))
        errors.push(`increment ${id}: unknown key "${key[1]}" (allowed: ${FIELDS.join(', ')})`);
    for (const field of FIELDS) {
      const inline = text.match(new RegExp(`(?:^|[\\s{,])${field}\\s*:\\s*\\[([^\\]]*)\\]`));
      const block = text.match(
        new RegExp(`(?:^|\\n)\\s*${field}\\s*:[ \\t]*\\n((?:[ \\t]*-[ \\t]*\\S+[ \\t]*(?:\\n|$))+)`),
      );
      if (inline) inc[field] = splitList(inline[1]);
      else if (block)
        inc[field] = block[1]
          .split('\n')
          .map((l) => unquote(l.replace(/^\s*-\s*/, '')))
          .filter(Boolean);
      else if (new RegExp(`(?:^|[\\s{,])${field}\\s*:`).test(outsideLists))
        errors.push(`increment ${id}: "${field}" must be a list`);
      for (const value of inc[field])
        if (!ID_PATTERNS[field].test(value)) errors.push(`increment ${id}: "${value}" is not a valid ${field} id`);
    }
    increments.push(inc);
  }
  return { increments, errors };
}

// A criterion is defined by a line that starts with its id, after any list, checkbox, table, heading, quote or emphasis
// marks, "Scenario:" or a story cell. A mention inside a sentence is not a criterion (PD-25).
const AC_LINE =
  /^(?:\s|[>*`#_+|-]|\[[ xX]\]|\[(?=AC-)|\d+[.)]\s|Scenario(?: Outline)?:|US-\d+\s*\|)*(AC-(\d+)\.\d+)(?![A-Za-z0-9]|\.\d)\s*(.*)/;
const AC_ID = /AC-\d+\.\d+/g;

/** Stories file → { criteria: Map(AC → {story, text}), priorities: Map(US → priority), mentioned: Set(AC) }. */
export function parseStories(text) {
  const criteria = new Map();
  const priorities = new Map();
  for (const line of text.split('\n')) {
    const story = line.match(/\b(US-\d+)\s*\[(Must|Should|Could|Won't)\]/i);
    if (story) priorities.set(story[1], story[2]);
    const ac = line.match(AC_LINE);
    if (ac && !criteria.has(ac[1]))
      criteria.set(ac[1], {
        story: `US-${ac[2]}`,
        text: ac[3]
          .replace(/[|*`]/g, '')
          .replace(/^[\s\]_]+/, '')
          .trim()
          .slice(0, 90),
      });
  }
  for (const ac of criteria.values()) ac.priority = priorities.get(ac.story) ?? 'Unknown';
  return { criteria, priorities, mentioned: new Set(text.match(AC_ID)) };
}

/**
 * What would let a requirement go untraced without anyone noticing: a Must story with no criteria, or an id that is
 * mentioned or tagged but that no line defines (a typo, or a layout the parser doesn't read).
 */
export function storyProblems({ criteria, priorities, mentioned }, tagged = []) {
  const problems = [];
  const covered = new Set([...criteria.values()].map((ac) => ac.story));
  const bare = [...priorities].filter(([id, priority]) => priority.toLowerCase() === 'must' && !covered.has(id));
  if (bare.length) problems.push(`Must stories without acceptance criteria: ${bare.map(([id]) => id).join(', ')}`);
  for (const [where, ids] of [
    [`mentioned in ${STORIES_FILE}`, mentioned],
    ['tagged in a test', tagged],
  ]) {
    const missing = [...new Set(ids)].filter((id) => !criteria.has(id));
    if (missing.length) problems.push(`Criteria ${where} but never defined: ${missing.join(', ')}`);
  }
  return problems;
}

export const parseOperationIds = (openapiText) =>
  new Set([...openapiText.matchAll(/^\s*operationId:\s*["']?([\w.-]+)["']?\s*$/gm)].map((m) => m[1]));

/** Checks the parsed scope against the spec and contract. No silent narrowing: every Must AC and operation must be placed. */
export function validateScope(scope, { criteria, priorities, operationIds }) {
  const errors = [...scope.errors];
  const owner = { stories: new Map(), acs: new Map(), operations: new Map() };
  const known = { stories: new Set(priorities.keys()), acs: new Set(criteria.keys()), operations: operationIds };
  for (const inc of scope.increments)
    for (const field of FIELDS)
      for (const value of inc[field]) {
        const label = { stories: 'story', acs: 'acceptance criterion', operations: 'operationId' }[field];
        if (!known[field].has(value))
          errors.push(
            `increment ${inc.id}: ${label} "${value}" does not exist in ${field === 'operations' ? CONTRACT_FILE : STORIES_FILE}`,
          );
        if (owner[field].has(value))
          errors.push(`${label} "${value}" is in two increments (${owner[field].get(value)} and ${inc.id})`);
        else owner[field].set(value, inc.id);
      }
  const mustAcs = [...criteria].filter(([, ac]) => ac.priority.toLowerCase() === 'must').map(([id]) => id);
  const unplacedAcs = mustAcs.filter((id) => !owner.acs.has(id));
  if (unplacedAcs.length)
    errors.push(
      `${unplacedAcs.length} Must acceptance criteria are in no increment: ${unplacedAcs.slice(0, 12).join(', ')}${unplacedAcs.length > 12 ? ', ...' : ''}`,
    );
  const unplacedOps = [...operationIds].filter((id) => !owner.operations.has(id));
  if (unplacedOps.length)
    errors.push(
      `${unplacedOps.length} contract operations are in no increment: ${unplacedOps.slice(0, 12).join(', ')}${unplacedOps.length > 12 ? ', ...' : ''}`,
    );
  return { errors, owner, mustAcs };
}

/** Cumulative scope: the union of increments from the first up to and including `current` (null = none yet). */
export function cumulative(scope, current) {
  const ids = scope.increments.map((i) => i.id);
  const errors = [];
  let upTo = -1;
  if (current != null) {
    upTo = ids.indexOf(current);
    if (upTo < 0) errors.push(`current increment "${current}" is not in ${SCOPE_FILE} (increments: ${ids.join(', ')})`);
  }
  const result = {
    current,
    errors,
    acs: new Set(),
    operations: new Set(),
    stories: new Set(),
    plannedAcs: new Map(),
    plannedOperations: new Map(),
  };
  scope.increments.forEach((inc, index) => {
    for (const [field, inScope, planned] of [
      ['acs', result.acs, result.plannedAcs],
      ['operations', result.operations, result.plannedOperations],
      ['stories', result.stories, new Map()],
    ])
      for (const value of inc[field])
        if (index <= upTo) inScope.add(value);
        else planned.set(value, inc.id);
  });
  return result;
}

export function readCurrentIncrement(root, env = process.env) {
  if (env.GATE_INCREMENT) return env.GATE_INCREMENT;
  const state = join(root, '.factory/state.yaml');
  if (!existsSync(state)) return null;
  const value = readFileSync(state, 'utf8')
    .match(/^increment\s*:\s*(.*)$/m)?.[1]
    ?.replace(/(^|\s)#.*$/, '')
    .trim();
  const clean = value ? unquote(value) : '';
  return clean === '' || clean === 'null' || clean === '~' || clean === 'none' ? null : clean;
}

/**
 * Resolves the scope for a gate run. Returns null when scope mode is off or there is no scope file (full scope,
 * today's behaviour); otherwise { current, acs, operations, plannedAcs, plannedOperations, summary, lines }.
 * Throws Error(message) for an invalid scope: the gate must fail, never narrow silently.
 */
export function resolveScope(root = '.', env = process.env) {
  if (env.GATE_SCOPE !== 'on') return null;
  const file = join(root, SCOPE_FILE);
  if (!existsSync(file)) return null;
  const read = (p) => (existsSync(join(root, p)) ? readFileSync(join(root, p), 'utf8') : '');
  const specs = { ...parseStories(read(STORIES_FILE)), operationIds: parseOperationIds(read(CONTRACT_FILE)) };
  const scope = parseScope(readFileSync(file, 'utf8'));
  const validated = validateScope(scope, specs);
  const cum = cumulative(scope, readCurrentIncrement(root, env));
  const errors = [...validated.errors, ...cum.errors];
  if (errors.length) throw new Error(`${SCOPE_FILE} is invalid:\n  - ${errors.join('\n  - ')}`);
  const mustInScope = validated.mustAcs.filter((id) => cum.acs.has(id)).length;
  const label = cum.current == null ? 'foundation only, no increment started' : `cumulative to ${cum.current}`;
  const summary = `scope: ${label} (${mustInScope} of ${validated.mustAcs.length} Must ACs, ${cum.operations.size} of ${specs.operationIds.size} operations)`;
  const lines = [...specs.operationIds]
    .sort()
    .map((id) => `${id} ${cum.operations.has(id) ? 'in' : 'out'} ${cum.plannedOperations.get(id) ?? '-'}`);
  return { ...cum, summary, lines };
}

if (process.argv[1] === fileURLToPath(import.meta.url) && process.argv[2] === 'resolve') {
  try {
    const scope = resolveScope('.', process.env);
    console.log(scope ? scope.summary : 'scope: full (every Must AC and every operation)');
    const out = process.argv[3] === '--out' ? process.argv[4] : null;
    if (out) {
      mkdirSync(dirname(out), { recursive: true });
      // One line per contract operation: "<operationId> in|out <increment that delivers it | ->". Read by ContractConformanceIT.
      writeFileSync(out, scope ? `${scope.lines.join('\n')}\n` : '');
    }
  } catch (error) {
    console.log(error.message);
    process.exit(1);
  }
}
