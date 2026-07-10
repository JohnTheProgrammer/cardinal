// Correctness gate for the MTG choice-family table: for each entry in
// MTG_CHOICE_FAMILIES, construct a candidate answer via its own build/options
// against a synthetic board and assert the ENGINE's real validateAnswer accepts
// it. Catches wrong keys/pools/counters in the client-side answer shapes.
//   Run:  npx tsx e2e/choice-verify.ts
import { mtgDsl } from '@cardinal/engine/dsls/mtg/index.js';
import { MTG_CHOICE_FAMILIES } from '../src/games/mtg/choiceFamilies.ts';

const c = (mtgDsl as any).cards as Record<string, any>;

// diverse board: creatures/lands/artifact/enchantment/pw per player, a tapped
// land, a stack instant, forests + a colorless card in the library.
const inst = (id: string, entityId: string, extra: any = {}) => ({ id, entityId, name: c[entityId]?.name ?? entityId, counters: {}, ...extra });
const P1bf = [
  inst('bf_cre', 'grizzly_bears'), inst('bf_cre2', 'birds_of_paradise'),
  inst('bf_land', 'island'), inst('bf_land2', 'forest', { counters: { tapped: true } }),
  inst('bf_art', 'sol_ring'), inst('bf_ench', 'leyline_binding'), inst('bf_pw', 'jaya_fiery_negotiator'),
];
const P2bf = [inst('p2_cre', 'grizzly_bears'), inst('p2_cre2', 'birds_of_paradise'), inst('p2_land', 'mountain')];
const mkZone = (p: string, tag: string) => [inst(`${p}_${tag}1`, 'lightning_bolt'), inst(`${p}_${tag}2`, 'grizzly_bears'), inst(`${p}_${tag}3`, 'island')];
const P1deck = [inst('d1', 'forest'), inst('d2', 'sol_ring'), inst('d3', 'grizzly_bears'), inst('d4', 'island'), inst('d5', 'lightning_bolt')];

const state: any = {
  players: ['P1', 'P2'],
  fields: {
    hand: { P1: mkZone('P1', 'h'), P2: mkZone('P2', 'h') },
    deck: { P1: P1deck, P2: mkZone('P2', 'd') },
    graveyard: { P1: mkZone('P1', 'g'), P2: mkZone('P2', 'g') },
    exile: { P1: [inst('P1_x1', 'lightning_bolt')], P2: [] },
    battlefield: { P1: P1bf, P2: P2bf },
    stack: [inst('stk1', 'lightning_bolt', { counters: { controller: 'P1' } })],
    pending_choices: [],
  },
  counters: { health: { P1: 20, P2: 20 }, energy: { P1: 0, P2: 0 } },
  turnState: { turnNumber: 2, activePlayerId: 'P1', phaseId: 'main1' },
  effects: [],
};

// counters the various validateAnswers read off the choice instance
const perChoice: Record<string, any> = {
  chain_of_smog_toss: { n: 2 }, occult_epiphany_toss: { x: 2 }, portal_to_phyrexia_toll: { n: 2 },
  doomsday_pile: { n: 5, self: '(none)' }, balance_keep: { keep: 1, kind: 'hand' },
  liliana_of_the_veil_split: { victim: 'P2' }, kaito_bane_of_nightmares_surveil: { n: 2 },
  expressive_iteration_sort: { n: 3 }, fire_covenant_divide: { x: 3 }, coalition_relic_hues: { n: 2 },
  torsten_founder_of_benalia_sift: { n: 3 }, myr_battlesphere_charge: { sphere: '(none)' },
  cascade: { hit: 'P1_x1', ids: 'P1_x1' }, twilight_diviner_pick: { candidates: 'bf_cre,bf_cre2' },
  dig_hand_bottom: { take: 1, ids: 'd1,d2,d3' }, preordain_scry: { n: 2 }, consider_surveil: { n: 1 },
  land_surveil: { n: 1 }, surveil_bin: { n: 2 }, ponder_arrange: { n: 3 }, senseis_divining_top_arrange: { n: 3 },
  pillage_the_bog_delve: { looked: 'd1,d2,d3' },
};

const mkChoice = (id: string) => ({ id: 'ch', entityId: id, name: c[id]?.name, counters: { chooser: 'P1', n: 3, ...(perChoice[id] ?? {}) } });

let fail = 0, pass = 0, skipped = 0;
const validate = (id: string, answer: any): string | true => {
  try { const r = c[id].validateAnswer(state, mkChoice(id), answer, 'P1'); return r === true ? true : String(r); }
  catch (e: any) { return `THREW ${e.message}`; }
};

for (const [id, spec] of Object.entries(MTG_CHOICE_FAMILIES)) {
  // Out of remit: this harness asserts the ENGINE's card-level validateAnswer
  // accepts an answer. Confirm-decline / generic templates (miracle_reveal,
  // miracle_cast) and non-card templates (land_surveil) carry no card-level
  // validateAnswer — the engine validates them generically — so there is
  // nothing here to check. Skip rather than false-fail.
  if (typeof c[id]?.validateAnswer !== 'function') {
    console.log(`SKIP ${id.padEnd(40)} no card-level validateAnswer (generic/confirm-decline path)`);
    skipped++;
    continue;
  }
  const ch = mkChoice(id);
  const counters = ch.counters;
  let answers: any[] = [];
  try {
    if (spec.family === 'orderedPick') {
      const pool = spec.pool(state, 'P1', counters);
      const ids = pool.map((x: any) => x.id);
      // try every split — some pick count must satisfy the engine
      for (let k = 0; k <= ids.length; k++) answers.push(spec.build(ids.slice(0, k), ids.slice(k)));
    } else if (spec.family === 'fixed') {
      answers = spec.options(state, 'P1', counters).map(o => o.answer);
    } else if (spec.family === 'partition') {
      const pool = spec.pool(state, 'P1', counters);
      const assign: Record<string, string> = {};
      pool.forEach((card: any, i: number) => { assign[card.id] = spec.bins[i % spec.bins.length]!.key; });
      answers = [spec.build(assign)];
    } else if (spec.family === 'distribute') {
      const amt = spec.amount(state, 'P1', counters);
      const t = spec.targets(state, 'P1', counters);
      if (t.length > 0) answers = [spec.build({ [t[0]!.id]: amt })];
    } else if (spec.family === 'palette') {
      const n = spec.count(counters);
      answers = [spec.build(Array.from({ length: n }, () => spec.symbols[0]!.key))];
    } else if (spec.family === 'name') {
      const cand = spec.candidates();
      answers = cand.length > 0 ? [spec.build(cand[0]!)] : [];
    }
  } catch (e: any) { console.log(`ERR  ${id.padEnd(40)} building answer threw: ${e.message}`); fail++; continue; }

  const results = answers.map(a => validate(id, a));
  const anyOk = results.some(r => r === true);
  if (anyOk) { pass++; }
  else {
    fail++;
    console.log(`FAIL ${id.padEnd(40)} no accepted answer. tried ${answers.length}. sample reject: ${results[0]}`);
  }
}
console.log(`\n${pass} passed, ${fail} failed, ${skipped} skipped of ${Object.keys(MTG_CHOICE_FAMILIES).length} family entries.`);
process.exit(fail > 0 ? 1 : 0);
