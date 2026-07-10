// Real-engine proof of the "attack a planeswalker" client work. The engine
// already accepts a declare_attackers answer with an `attackTargets`
// { attackerId → planeswalkerId } map (cards.ts declare_attackers); the client
// only ever sent `{ attackerIds }`, so attackers always hit the player. This
// asserts the composed answer the client now sends is honoured end-to-end:
//   1. the pending declare_attackers choice accepts { attackerIds, attackTargets };
//   2. the attacker's `attackTarget` counter is set to the planeswalker; and
//   3. after unblocked combat damage the PLANESWALKER loses loyalty (not the
//      defending player's life).
//   Run:  npx tsx e2e/planeswalker-attack.test.ts
import { LocalMatchSession } from '@cardinal/engine/session/index.js';
import { mtgDsl, buildMtgState, RED_AGGRO, BLUE_TEMPO } from '@cardinal/engine/dsls/mtg/index.js';
import { attackerChoiceId, blockerChoiceId } from '../src/games/mtg/engine.ts';

const P1 = 'player_1', P2 = 'player_2';
let failures = 0;
const ok = (c: boolean, l: string): void => { console.log(`${c ? 'PASS' : 'FAIL'}  ${l}`); if (!c) failures++; };

const raw = buildMtgState({ seed: 'pw-1', decks: { [P1]: [...RED_AGGRO], [P2]: [...BLUE_TEMPO] }, validateDecks: true });
const s = new LocalMatchSession({ dsl: mtgDsl, initialState: raw, bots: {}, maxBotActions: 5000 }) as unknown as {
  state: { turnState: { phaseId: string }; fields: Record<string, Record<string, { id: string; entityId: string; counters?: Record<string, unknown> }[]>>; counters: Record<string, Record<string, number>> };
  seat: (p: string) => { actions: () => { type: string; payload?: Record<string, unknown> }[]; submit: (a: unknown) => void; view: () => unknown };
  debugMutate: (fn: (d: unknown) => void) => void;
};

// keep opening hands
for (let i = 0; i < 12; i++) {
  let acted = false;
  for (const pid of [P1, P2]) {
    const keep = s.seat(pid).actions().find(a => a.type === 'SUBMIT_CHOICE'
      && ((a.payload as { answer?: { mulligan?: unknown } })?.answer?.mulligan !== true));
    if (keep) { s.seat(pid).submit(keep); acted = true; }
  }
  if (!acted) break;
}
// advance P1's turn to a main phase
for (let i = 0; i < 20 && !/main/.test(s.state.turnState.phaseId); i++) {
  let acted = false;
  for (const pid of [P1, P2]) {
    const pass = s.seat(pid).actions().find(a => a.type === 'EXCHANGE_PRIORITY');
    if (pass) { s.seat(pid).submit(pass); acted = true; }
  }
  if (!acted) break;
}

// inject a ready attacker (Spectral Sailor, 1/1) for P1 and a planeswalker
// (Jaya, loyalty 5) for P2.
let atkId = '', pwId = '';
s.debugMutate((draft: unknown) => {
  const d = draft as { fields: Record<string, Record<string, { id: string; entityId: string; counters?: Record<string, unknown>; tapped?: boolean }[]>> };
  const take = (p: string): { id: string; entityId: string; counters?: Record<string, unknown>; tapped?: boolean } =>
    d.fields.hand[p]!.pop() ?? d.fields.deck[p]!.pop()!;
  // NB: instances are denormalized (inline power/toughness/types), so a clean
  // vanilla 1/1 needs those overwritten, not just entityId.
  const atk = take(P1) as Record<string, unknown>;
  Object.assign(atk, { entityId: 'spectral_sailor', name: 'Spectral Sailor', types: ['creature'], power: 1, toughness: 1, triggers: {}, abilities: {}, choices: {}, counters: { enteredOnTurn: -5 }, tapped: false });
  atkId = atk.id as string;
  d.fields.battlefield[P1]!.push(atk as unknown as { id: string; entityId: string });
  const pw = take(P2) as Record<string, unknown>;
  Object.assign(pw, { entityId: 'jaya_fiery_negotiator', name: 'Jaya, Fiery Negotiator', types: ['planeswalker'], counters: { loyalty: 5 } });
  pwId = pw.id as string;
  d.fields.battlefield[P2]!.push(pw as unknown as { id: string; entityId: string });
});
ok(atkId !== '' && pwId !== '', 'injected a ready Spectral Sailor (P1) and Jaya planeswalker (P2)');

// advance to P1's declare-attackers choice
for (let i = 0; i < 20 && attackerChoiceId(s.seat(P1).actions()) === ''; i++) {
  const pass = s.seat(P1).actions().find(a => a.type === 'EXCHANGE_PRIORITY');
  if (pass) { s.seat(P1).submit(pass); continue; }
  const pass2 = s.seat(P2).actions().find(a => a.type === 'EXCHANGE_PRIORITY');
  if (pass2) { s.seat(P2).submit(pass2); continue; }
  break;
}
const attackId = attackerChoiceId(s.seat(P1).actions());
ok(attackId !== '', `reached P1's declare-attackers choice (phase ${s.state.turnState.phaseId})`);

// 1. the composed answer (what the client now sends) is accepted
s.seat(P1).submit({ type: 'SUBMIT_CHOICE', playerId: P1, payload: {
  choiceId: attackId, answer: { attackerIds: [atkId], attackTargets: { [atkId]: pwId } },
} });
const atkAfter = s.state.fields.battlefield[P1]!.find(c => c.id === atkId);
ok(!!atkAfter && atkAfter.counters?.attackTarget === pwId,
  "the attacker's attackTarget counter is set to the planeswalker (answer honoured)");

// 2. settle combat with no blocks → the planeswalker takes the damage
for (let i = 0; i < 30; i++) {
  const loy = s.state.fields.battlefield[P2]!.find(c => c.id === pwId)?.counters?.loyalty;
  if (typeof loy === 'number' && loy < 5) break;
  let acted = false;
  for (const pid of [P2, P1]) {
    const blk = blockerChoiceId(s.seat(pid).actions());
    if (blk) { s.seat(pid).submit({ type: 'SUBMIT_CHOICE', playerId: pid, payload: { choiceId: blk, answer: { blocks: [] } } }); acted = true; continue; }
    const pass = s.seat(pid).actions().find(a => a.type === 'EXCHANGE_PRIORITY');
    if (pass) { s.seat(pid).submit(pass); acted = true; }
  }
  if (!acted) break;
}
const pwLoyalty = s.state.fields.battlefield[P2]!.find(c => c.id === pwId)?.counters?.loyalty;
ok(pwLoyalty === 4, `planeswalker lost 1 loyalty to the 1/1 attacker (5 → ${pwLoyalty})`);
ok(s.state.counters.health[P2] === 20, "the defending player's life is untouched (damage went to the planeswalker)");

console.log(failures === 0 ? '\nALL PASS' : `\n${failures} FAILURE(S)`);
process.exit(failures === 0 ? 0 : 1);
