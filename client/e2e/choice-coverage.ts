// PREVENTION GUARD (see choiceFamilies.ts header). Every MTG `type:['choice']`
// template must be answerable by this client, or a game freezes when it's
// posted (the deadlock class we hit dogfooding: Undercity Sewers surveil, Flow
// State dig, …). A template is answerable iff EITHER
//   (a) the client renders it — a MTG_CHOICE_FAMILIES entry, a bespoke renderer
//       (an `=== 'id'` case in choices.ts), or combat (table.ts); OR
//   (b) the engine enumerates it — its enumerateAnswers yields ≥1 valid answer,
//       or it accepts the empty {} answer, so renderGeneric has something to show.
// Anything that is NEITHER is a deadlock. Adding such a card turns this red;
// give it a family entry (or authored enumerateAnswers) to go green.
//   Run:  npx tsx e2e/choice-coverage.ts
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { mtgDsl } from '@cardinal/mtg';
import { MTG_CHOICE_FAMILIES } from '../src/games/mtg/choiceFamilies.ts';

const here = dirname(fileURLToPath(import.meta.url));
const c = (mtgDsl as any).cards as Record<string, any>;

// client-rendered templates: family entries + every `=== 'id'` case in the
// choices.ts dispatch (bespoke renderers) + combat (answered by table.ts).
const handled = new Set<string>(['declare_attackers', 'declare_blockers']);
for (const k of Object.keys(MTG_CHOICE_FAMILIES)) handled.add(k);
const choicesSrc = readFileSync(join(here, '../src/games/mtg/choices.ts'), 'utf8');
for (const m of choicesSrc.matchAll(/template\s*===\s*'([a-z0-9_]+)'/g)) handled.add(m[1]!);

// Single {key:id} card-picks the generic renderer handles given board state
// (duplicate legends, a token, an exiled/graveyard card) — no family needed.
// They only fail the synthetic board below for lack of that specific state.
const KNOWN_GENERIC = new Set<string>([
  'legend_rule', 'esikas_chariot_copycat', 'karn_scion_of_urza_retrieve', 'night_nurse_healer_of_heroes_heal',
]);

// diverse-type board so single-target soup answers can validate
const T = [['art', 'sol_ring'], ['ench', 'leyline_binding'], ['cre', 'birds_of_paradise'], ['pw', 'jaya_fiery_negotiator'],
  ['ins', 'lightning_bolt'], ['sor', 'faithless_looting'], ['lnd', 'island'], ['crea2', 'grizzly_bears']];
const mk = (p: string) => T.map(([k, e]) => ({ id: `${p}_${k}`, entityId: e!, name: e, counters: { plus1: 0 }, owner: p.startsWith('P1') ? 'P1' : 'P2' }));
const state: any = {
  players: ['P1', 'P2'],
  fields: {
    hand: { P1: mk('P1zh'), P2: mk('P2zh') }, deck: { P1: mk('P1zd'), P2: mk('P2zd') },
    graveyard: { P1: mk('P1zg'), P2: mk('P2zg') }, exile: { P1: mk('P1zx'), P2: [] },
    battlefield: { P1: mk('P1zb'), P2: mk('P2zb') }, stack: [], pending_choices: [],
  },
  counters: { energy: { P1: 5, P2: 0 }, health: { P1: 20, P2: 20 }, floating_mana: { P1: '', P2: '' } },
  turnState: { turnNumber: 2, activePlayerId: 'P1', phaseId: 'main1' }, effects: [],
};
const dTop = state.fields.deck.P1.map((x: any) => x.id);
const mkCh = (id: string) => ({
  id: 'ch', entityId: id, name: c[id]?.name, counters: {
    chooser: 'P1', n: 3, take: 2, ids: dTop.slice(0, 3).join(','), excess: 1, source: 'P1zb_cre',
    mode: 'nontoken', amount: 3, victim: 'P2', jailer: 'P1zb_cre', x: 3, color: '', card: 'P1zg_sor',
    // window_cast / emergent bin / hidden_strings pull (batch 12): exiled-set
    // and stamped-target CSVs their enumerations read.
    cards: 'P1zx_ins,P1zx_sor', targets: 'P1zb_cre,P2zb_cre', caster: 'P1',
  },
});
const tryV = (d: any, ch: any, a: any) => { try { return d.validateAnswer?.(state, ch, a, 'P1') === true; } catch { return false; } };

const deadlocks: string[] = [];
let templates = 0, clientCovered = 0, engineCovered = 0;
for (const [id, d] of Object.entries(c).filter(([, d]) => Array.isArray(d.types) && d.types.includes('choice'))) {
  templates++;
  if (handled.has(id)) { clientCovered++; continue; }
  if (KNOWN_GENERIC.has(id)) { engineCovered++; continue; }
  const ch = mkCh(id);
  let soup: any[] = [];
  try { soup = d.enumerateAnswers?.(state, ch, 'P1') ?? []; } catch { /* ignore */ }
  const nonEmpty = soup.filter(a => Object.keys(a).length > 0 && tryV(d, ch, a));
  if (nonEmpty.length > 0 || tryV(d, ch, {})) { engineCovered++; continue; }
  deadlocks.push(`${id.padEnd(40)} ${c[id]?.name ?? ''}`);
}

console.log(`${templates} choice templates: ${clientCovered} client-rendered, ${engineCovered} engine-enumerable, ${deadlocks.length} DEADLOCK.`);
if (deadlocks.length > 0) {
  console.log('\nUnanswerable choice templates (would freeze the game when posted):');
  for (const d of deadlocks.sort()) console.log('  ' + d);
  console.log('\nGive each a MTG_CHOICE_FAMILIES entry / bespoke renderer, or authored enumerateAnswers.');
}
process.exit(deadlocks.length > 0 ? 1 : 0);
