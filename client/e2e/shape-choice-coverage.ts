// PREVENTION GUARD — the GA + HS twin of e2e/choice-coverage.ts (MTG), driven
// by the new interaction-shape vocabulary. Two invariants:
//
//   1. The client's shape-widget REGISTRY is EXHAUSTIVE over the protocol
//      vocabulary (`INTERACTION_SHAPE_KINDS`). A future new kind with no widget
//      turns this red (it is ALSO a compile error via the mapped WidgetTable —
//      this is the runtime belt-and-suspenders).
//
//   2. Every `type:'choice'` template in the GA and HS registries can reach
//      SOMETHING submittable — no dead end. A template is covered iff EITHER
//        (a) it is BESPOKE-handled by the adapter (retaliation compose,
//            mulligan overlay); OR
//        (b) its declared answerShape is SELF-DESCRIBING — the widget builds a
//            valid answer with no server offers (confirm-decline, scalar with a
//            static bound, palette, name, immediate); OR
//        (c) it is ENUMERABLE-rendered — it carries an `enumerateAnswers`, so
//            the generic floor (and the offers-driven composable widgets) always
//            have ≥1 offer to show. (The engine's interaction-shape conformance
//            test proves those enumerations actually yield LEGAL answers —
//            STALL == 0 — so (c) is a real, not nominal, floor.)
//   Anything that is NONE of these is a potential freeze. Adding such a card
//   turns this red; give it a bespoke path, a self-describing shape, or an
//   authored enumerateAnswers.
//     Run:  npx tsx e2e/shape-choice-coverage.ts
import { INTERACTION_SHAPE_KINDS, type InteractionShape } from '@cardinal/protocol';
import { SHAPE_WIDGET_KINDS } from '../src/ui/shapes/kinds.ts';
import { grandArchiveDsl } from '@cardinal/engine/dsls/grand-archive/index.js';
import { hearthstoneDsl } from '@cardinal/engine/dsls/hearthstone/index.js';

let failures = 0;
const fail = (msg: string): void => { console.log('  ✗ ' + msg); failures++; };

// ── 1. registry exhaustiveness ───────────────────────────────────────────────
const missing = INTERACTION_SHAPE_KINDS.filter(k => !SHAPE_WIDGET_KINDS.includes(k));
const extra = SHAPE_WIDGET_KINDS.filter(k => !(INTERACTION_SHAPE_KINDS as readonly string[]).includes(k));
console.log(`Widget registry: ${SHAPE_WIDGET_KINDS.length}/${INTERACTION_SHAPE_KINDS.length} kinds covered.`);
if (missing.length) fail(`registry is MISSING widgets for: ${missing.join(', ')}`);
if (extra.length) fail(`registry has widgets for unknown kinds: ${extra.join(', ')}`);

// ── 2. per-game dead-end check ───────────────────────────────────────────────

/** A shape whose widget composes a valid answer with NO server offers. */
function selfDescribing(shape: InteractionShape): boolean {
  switch (shape.kind) {
    case 'immediate':
    case 'confirm-decline':
    case 'palette':
    case 'name':
      return true;
    case 'scalar':
      return typeof shape.max === 'number';
    default:
      return false;
  }
}

// Bespoke, template-keyed adapter paths that render WITHOUT the shape floor.
const BESPOKE: Record<string, Set<string>> = {
  'grand-archive': new Set(['retaliation']), // compose-a-set toggles + CONFIRM
  hearthstone: new Set(['mulligan']),        // the dedicated mulligan overlay
};

function isChoice(def: { types?: unknown; type?: unknown }): boolean {
  const t = def.types ?? (def.type ? [def.type] : []);
  return Array.isArray(t) ? t.includes('choice') : t === 'choice';
}

function checkGame(name: string, dsl: { cards?: Record<string, any> }): void {
  const cards = dsl.cards ?? {};
  const bespoke = BESPOKE[name] ?? new Set<string>();
  let templates = 0, bespokeN = 0, selfN = 0, enumN = 0;
  const deadEnds: string[] = [];
  for (const [id, def] of Object.entries(cards)) {
    if (!isChoice(def)) continue;
    templates++;
    const shape = def.answerShape as InteractionShape | undefined;
    if (!shape) { deadEnds.push(`${id.padEnd(40)} (no answerShape — undeclared)`); continue; }
    if (!SHAPE_WIDGET_KINDS.includes(shape.kind)) {
      deadEnds.push(`${id.padEnd(40)} (no widget for kind '${shape.kind}')`);
      continue;
    }
    if (bespoke.has(id)) { bespokeN++; continue; }
    if (selfDescribing(shape)) { selfN++; continue; }
    if (typeof def.enumerateAnswers === 'function') { enumN++; continue; }
    deadEnds.push(`${id.padEnd(40)} (${shape.kind}: needs offers but has no enumerateAnswers)`);
  }
  console.log(`\n${name}: ${templates} choice templates — ${bespokeN} bespoke, ${selfN} self-describing shape, ${enumN} enumerable-floor, ${deadEnds.length} DEAD-END.`);
  if (templates === 0) fail(`${name}: found NO choice templates (registry not loaded?)`);
  for (const d of deadEnds.sort()) fail(`${name}: ${d}`);
}

checkGame('grand-archive', grandArchiveDsl);
checkGame('hearthstone', hearthstoneDsl);

console.log(failures === 0 ? '\nAll clear — no choice template can reach a dead end.' : `\n${failures} problem(s).`);
process.exit(failures > 0 ? 1 : 0);
