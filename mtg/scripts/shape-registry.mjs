// ─── Interaction-shape registry report ───────────────────────────────────────
//
//   npx tsx scripts/shape-registry.mjs   (uses the sibling repo's tsx bin if the
//                                          copy has no node_modules)
//
// Lives in @cardinal/mtg because the report spans EVERY game's vocabulary and
// mtg is downstream of the engine (which owns HS/GA) — the one workspace that
// can see all three DSLs.
//
// Emits reports/shape-registry.md: per game, every `choice` template with its
// declared interaction shape, the card(s)/site that POST it, and — where the
// latest seat-fuzz census (reports/seat-fuzz-latest.json) has data — how often
// the fuzzer exercised it and an example answer. Also prints headline counts.
//
// This is the human-readable dual of the conformance suite: totality/honesty are
// asserted in jest; this file makes the whole vocabulary legible at a glance.

import { mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { mtgDsl } from '../src/index.ts';
import { hearthstoneDsl } from '@cardinal/engine/dsls/hearthstone/index.js';
import { grandArchiveDsl } from '@cardinal/engine/dsls/grand-archive/index.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = join(root, 'reports');
mkdirSync(outDir, { recursive: true });

// ─── choice templates + declared shapes per game ─────────────────────────────

function choiceTemplates(dsl) {
  const cards = dsl.cards ?? {};
  const choices = [];
  const cardIds = new Set();
  for (const [id, def] of Object.entries(cards)) {
    const t = def.types ?? (def.type ? [def.type] : []);
    const isChoice = Array.isArray(t) ? t.includes('choice') : t === 'choice';
    if (isChoice) choices.push({ id, shape: def.answerShape });
    else cardIds.add(id);
  }
  return { choices: choices.sort((a, b) => a.id.localeCompare(b.id)), cardIds };
}

/** The card that posts a lifted choice: longest real-card-id prefix of the
 *  template id. System choices (no card prefix) report '(system)'. */
function postingCard(templateId, cardIds) {
  let best;
  for (const c of cardIds) {
    if (templateId.startsWith(c + '_') && (best === undefined || c.length > best.length)) best = c;
  }
  return best ?? '(system)';
}

/** Compact one-line rendering of a shape's semantic fields. */
function shapeDetail(shape) {
  if (!shape) return '—';
  const { kind, presentation, enumerable, ...rest } = shape;
  const parts = Object.entries(rest).map(([k, v]) => `${k}=${Array.isArray(v) ? `[${v.join(',')}]` : v}`);
  if (enumerable) parts.push('enumerable');
  return parts.join(' ');
}

// ─── fuzz census (optional) — choiceId → template, counts + example answer ────

function loadCensus() {
  const path = join(outDir, 'seat-fuzz-latest.json');
  if (!existsSync(path)) return null;
  try { return JSON.parse(readFileSync(path, 'utf8')); } catch { return null; }
}

function templateIdFromChoiceId(choiceId, known) {
  const body = choiceId.startsWith('choice_') ? choiceId.slice(7) : choiceId;
  let best;
  for (const id of known) {
    if ((body === id || body.startsWith(id + '_')) && (best === undefined || id.length > best.length)) best = id;
  }
  return best;
}

/** Map game → (templateId → {count, example}) from the census shape list. */
function censusByTemplate(census, game, known) {
  const g = census?.games?.find(x => x.game === game);
  const out = new Map();
  if (!g) return out;
  for (const s of g.shapes ?? []) {
    if (s.actionType !== 'SUBMIT_CHOICE') continue;
    const p = s.example?.payload;
    if (!p?.choiceId) continue;
    const tid = templateIdFromChoiceId(p.choiceId, known);
    if (!tid) continue;
    const cur = out.get(tid) ?? { count: 0, example: undefined };
    cur.count += s.count ?? 0;
    if (cur.example === undefined && p.answer !== undefined) cur.example = p.answer;
    out.set(tid, cur);
  }
  return out;
}

// ─── build the report ────────────────────────────────────────────────────────

const census = loadCensus();
const GAMES = [
  { game: 'mtg', dsl: mtgDsl },
  { game: 'hearthstone', dsl: hearthstoneDsl },
  { game: 'grand-archive', dsl: grandArchiveDsl },
];

const L = [];
L.push('# Interaction-Shape Registry');
L.push('');
L.push(`Generated: ${new Date().toISOString()}`);
L.push('');
L.push(census
  ? `Fuzz census: reports/seat-fuzz-latest.json (generated ${census.generatedAt})`
  : 'Fuzz census: none found (run `npx tsx scripts/seat-fuzz.mjs` first for exercise data).');
L.push('');

const headline = {};
for (const { game, dsl } of GAMES) {
  const { choices, cardIds } = choiceTemplates(dsl);
  const byTemplate = census ? censusByTemplate(census, game, new Set(choices.map(c => c.id))) : new Map();

  // Per-kind tally for the headline.
  const kinds = {};
  for (const c of choices) { const k = c.shape?.kind ?? 'MISSING'; kinds[k] = (kinds[k] ?? 0) + 1; }
  headline[game] = { total: choices.length, kinds };

  L.push(`## ${game} — ${choices.length} choice templates`);
  L.push('');
  L.push('Shapes: ' + Object.entries(kinds).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k}×${n}`).join(', '));
  L.push('');
  L.push('| template | kind | shape | posts from | fuzz× | example answer |');
  L.push('| --- | --- | --- | --- | ---: | --- |');
  for (const c of choices) {
    const ex = byTemplate.get(c.id);
    const example = ex?.example !== undefined ? '`' + JSON.stringify(ex.example) + '`' : '';
    L.push(`| ${c.id} | ${c.shape?.kind ?? '—'} | ${shapeDetail(c.shape)} | ${postingCard(c.id, cardIds)} | ${ex?.count ?? ''} | ${example} |`);
  }
  L.push('');
}

// ─── headline stats ──────────────────────────────────────────────────────────

L.splice(6, 0, ...(() => {
  const rows = ['## Headline', '', '| game | templates | composable | enumerable |', '| --- | ---: | ---: | ---: |'];
  for (const { game } of GAMES) {
    const h = headline[game];
    const enumerable = h.kinds.enumerable ?? 0;
    rows.push(`| ${game} | ${h.total} | ${h.total - enumerable} | ${enumerable} |`);
  }
  rows.push('');
  return rows;
})());

const md = L.join('\n');
writeFileSync(join(outDir, 'shape-registry.md'), md);

console.log('Wrote reports/shape-registry.md');
for (const { game } of GAMES) {
  const h = headline[game];
  console.log(`  ${game}: ${h.total} templates — ` +
    Object.entries(h.kinds).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k}×${n}`).join(', '));
}
