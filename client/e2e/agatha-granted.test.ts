// Real-engine proof of the Agatha's Soul Cauldron client work. The {T} harvest
// ability is not enumerable yet (engine gap — graveyard cards aren't in the
// target universe), so we can't reach the granted state by playing; instead we
// INJECT a post-harvest board via debugMutate (a live Cauldron + a creature with
// a +1/+1 counter + a creature card exiled-with the Cauldron) and assert:
//   1. the engine enumerates a GRANTED ACTIVATE_ABILITY on the recipient carrying
//      the new `grantedFrom` payload field (sourced from the donor card), and
//   2. the client names it via `cardDefOf(`${grantedFrom}_${abilityKey}`)` — the
//      donor's lifted template — NOT `${recipient.entityId}_${key}` (which misses).
//   Run:  npx tsx e2e/agatha-granted.test.ts
import { LocalMatchSession } from '@cardinal/engine/session/index.js';
import { mtgDsl, buildMtgState, RED_AGGRO, BLUE_TEMPO } from '@cardinal/engine/dsls/mtg/index.js';
import { cardDefOf } from '../src/games/mtg/engine.ts';

const P1 = 'player_1', P2 = 'player_2';
let failures = 0;
const ok = (c: boolean, l: string): void => { console.log(`${c ? 'PASS' : 'FAIL'}  ${l}`); if (!c) failures++; };

const cards = mtgDsl.cards ?? {};
type Def = { types?: string[]; abilities?: Record<string, { activated?: boolean; tapCost?: boolean; manaCost?: string }> };
const def = (id: string): Def | undefined => cards[id] as Def | undefined;

// donor pool: creature cards with a {T}, no-mana activated ability that has a
// lifted, NAMED template `${id}_${key}` (payable by an untapped recipient).
const donors: { id: string; key: string; tplName: string }[] = [];
for (const [id, d] of Object.entries(cards) as [string, Def][]) {
  if (!d.types?.includes('creature')) continue;
  for (const [key, ab] of Object.entries(d.abilities ?? {})) {
    if (ab.activated === false || !ab.tapCost || ab.manaCost) continue;
    const tpl = cards[`${id}_${key}`] as { name?: string } | undefined;
    if (tpl?.name) donors.push({ id, key, tplName: tpl.name });
  }
}
ok(donors.length > 0, `cube has ${donors.length} {T}/no-mana donor abilities with named templates`);

// vanilla recipient: a creature with NO activated ability of its own (so the only
// ACTIVATE_ABILITY on it will be the granted one).
const recipientId = (Object.entries(cards) as [string, Def][]).find(([, d]) =>
  d.types?.includes('creature') && !Object.values(d.abilities ?? {}).some(a => a.activated !== false))?.[0];
ok(!!recipientId, `cube has a vanilla recipient creature (${recipientId})`);

// sanity: the card and its lifted templates are actually implemented
ok(!!cards['agathas_soul_cauldron'], "agathas_soul_cauldron card def exists");
ok(!!cards['agathas_soul_cauldron_grant_target'], "grant_target choice template exists (client renders it)");

function tryDonor(donor: { id: string; key: string; tplName: string }): boolean {
  const raw = buildMtgState({ seed: 'agatha-1', decks: { [P1]: [...RED_AGGRO], [P2]: [...BLUE_TEMPO] }, validateDecks: true });
  const session = new LocalMatchSession({ dsl: mtgDsl, initialState: raw, bots: {}, maxBotActions: 5000 });
  // resolve opening mulligans (keep) so the game enters play (no frozen choice)
  for (let i = 0; i < 12; i++) {
    let acted = false;
    for (const pid of [P1, P2]) {
      const keep = session.seat(pid).actions().find(a => a.type === 'SUBMIT_CHOICE'
        && ((a.payload as { answer?: { mulligan?: unknown } })?.answer?.mulligan !== true));
      if (keep) { session.seat(pid).submit(keep); acted = true; }
    }
    if (!acted) break;
  }
  let recipId = '';
  session.debugMutate((draft: { fields: Record<string, Record<string, { id: string; entityId: string; counters?: Record<string, unknown>; tapped?: boolean }[]>> }) => {
    const take = () => draft.fields.hand[P1]!.pop() ?? draft.fields.deck[P1]!.pop()!;
    const cauldron = take(); cauldron.entityId = 'agathas_soul_cauldron'; cauldron.counters = { source: cauldron.id };
    const recip = take(); recip.entityId = recipientId!; recip.counters = { plus1: 1, enteredOnTurn: -5 }; recip.tapped = false; recipId = recip.id;
    const exiled = take(); exiled.entityId = donor.id; exiled.counters = { exiledWith: cauldron.id };
    draft.fields.battlefield[P1]!.push(cauldron, recip);
    draft.fields.exile[P1]!.push(exiled);
  });
  const actions = session.seat(P1).actions();
  const granted = actions.find(a => a.type === 'ACTIVATE_ABILITY'
    && (a.payload as { grantedFrom?: string })?.grantedFrom === donor.id
    && (a.payload as { sourceId?: string })?.sourceId === recipId);
  if (!granted) return false;
  const p = granted.payload as { abilityKey: string; grantedFrom: string };
  // the CLIENT's naming: donor-keyed template resolves; recipient-keyed misses.
  ok(cardDefOf(`${p.grantedFrom}_${p.abilityKey}`)?.name != null,
    `granted ability names via DONOR template ${p.grantedFrom}_${p.abilityKey} ("${cardDefOf(`${p.grantedFrom}_${p.abilityKey}`)?.name}")`);
  ok(cardDefOf(`${recipientId}_${p.abilityKey}`) === undefined,
    'the OLD recipient-keyed lookup would have missed (confirms the fix was needed)');
  return true;
}

let proven = false;
for (const donor of donors.slice(0, 25)) { if (tryDonor(donor)) { proven = true; break; } }
ok(proven, 'engine enumerated a granted ACTIVATE_ABILITY with grantedFrom on the counter-bearing recipient');

console.log(failures === 0 ? '\nALL PASS' : `\n${failures} FAILURE(S)`);
process.exit(failures === 0 ? 0 : 1);
