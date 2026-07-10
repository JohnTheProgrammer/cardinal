// Real-engine proof that the client's combat rework matches the engine's new
// model: DECLARE_ATTACKERS/DECLARE_BLOCKERS are internal now, so combat is a
// `declare_attackers`/`declare_blockers` PENDING CHOICE answered via
// SUBMIT_CHOICE. Drives an actual LocalMatchSession (both seats, no bots) with a
// tiny play-out policy and, at every combat choice reached, asserts the client
// affordance readers extract the right offers and that a composed SUBMIT_CHOICE
// is ACCEPTED by the host.  Run:  npx tsx e2e/combat-choice.test.ts
import { LocalMatchSession } from '@cardinal/engine/session/index.js';
import { mtgDsl, buildMtgState, BLUE_TEMPO, RED_AGGRO } from '@cardinal/engine/dsls/mtg/index.js';
import type { GameAction } from '@cardinal/engine/engine/types.js';
import {
  attackerChoiceId, attackerCandidates, blockerChoiceId, blockPairs, isCombatChoice, headChoice, chooserOf,
} from '../src/games/mtg/engine.ts';

let failures = 0;
const ok = (c: boolean, l: string): void => { console.log(`${c ? 'PASS' : 'FAIL'}  ${l}`); if (!c) failures++; };

const raw = buildMtgState({ seed: 'combat-test-1', decks: { player_1: [...RED_AGGRO], player_2: [...BLUE_TEMPO] }, validateDecks: true });
const session = new LocalMatchSession({ dsl: mtgDsl, initialState: raw, bots: {}, maxBotActions: 5000 });

// capture per-seat error events so we can assert a submit was accepted
const errors: Record<string, string[]> = { player_1: [], player_2: [] };
for (const pid of ['player_1', 'player_2']) session.seat(pid).onEvent(e => { if (e.kind === 'error') errors[pid]!.push(e.message); });

const answerOf = (a: GameAction): Record<string, unknown> => ((a.payload ?? {}).answer ?? {}) as Record<string, unknown>;

/** Tiny play-out policy: keep mulligans, develop (land then a spell), else pass.
 *  Combat choices are handled by the caller, not here. */
function pick(actions: GameAction[]): GameAction {
  const mull = actions.find(a => a.type === 'SUBMIT_CHOICE' && ('mulligan' in answerOf(a) || 'keep' in answerOf(a)) && answerOf(a).mulligan !== true);
  if (mull) return mull;
  const land = actions.find(a => a.type === 'PLAY_LAND');
  if (land) return land;
  const spell = actions.find(a => a.type === 'CAST_SPELL');
  if (spell) return spell;
  const pass = actions.find(a => a.type === 'EXCHANGE_PRIORITY');
  return pass ?? actions[0]!;
}

let testedAttack = false, testedAttackWithCreature = false, testedBlock = false;

for (let step = 0; step < 4000 && !(testedAttackWithCreature && testedBlock); step++) {
  let acted = false;
  for (const pid of ['player_1', 'player_2']) {
    const seat = session.seat(pid);
    const actions = seat.actions();
    if (actions.length === 0) continue;
    acted = true;

    const atkId = attackerChoiceId(actions);
    const blkId = blockerChoiceId(actions);

    if (atkId) {
      // ── validate the declare-attackers choice against the live offers ──
      const choice = headChoice(seat.view() as never);
      if (!testedAttack) {
        ok(choice != null && isCombatChoice(choice), 'declare-attackers head choice is a combat choice (excluded from generic overlay)');
        ok(chooserOf(choice!) === pid, 'declare-attackers chooser is the acting (active) seat');
        ok(actions.some(a => a.type === 'SUBMIT_CHOICE' && Array.isArray(answerOf(a).attackerIds)), 'offers carry SUBMIT_CHOICE answers with attackerIds');
        ok(actions.every(a => a.type === 'SUBMIT_CHOICE'), 'game is FROZEN by the choice — only SUBMIT_CHOICE offered (no pass)');
        testedAttack = true;
      }
      const cands = attackerCandidates(actions);
      if (cands.length > 0 && !testedAttackWithCreature) {
        // attack with everyone able — the composed answer must be accepted
        const before = errors[pid]!.length;
        seat.submit({ type: 'SUBMIT_CHOICE', playerId: pid, payload: { choiceId: atkId, answer: { attackerIds: cands } } });
        ok(errors[pid]!.length === before, `attack with ${cands.length} declared creature(s) ACCEPTED (composed SUBMIT_CHOICE)`);
        testedAttackWithCreature = true;
      } else {
        // decline path ("No attacks") — the empty answer must be accepted
        const before = errors[pid]!.length;
        seat.submit({ type: 'SUBMIT_CHOICE', playerId: pid, payload: { choiceId: atkId, answer: { attackerIds: [] } } });
        ok(errors[pid]!.length === before, 'empty "No attacks" decline ACCEPTED');
      }
      continue;
    }

    if (blkId) {
      const pairs = blockPairs(actions);
      const choice = headChoice(seat.view() as never);
      ok(choice != null && isCombatChoice(choice), 'declare-blockers head choice is a combat choice');
      ok(chooserOf(choice!) === pid, 'declare-blockers chooser is the DEFENDING seat');
      const answer = pairs.length > 0 ? { blocks: [pairs[0]!] } : { blocks: [] };
      const before = errors[pid]!.length;
      seat.submit({ type: 'SUBMIT_CHOICE', playerId: pid, payload: { choiceId: blkId, answer } });
      ok(errors[pid]!.length === before, `block declaration ACCEPTED (${pairs.length > 0 ? 'one block' : 'no blocks'})`);
      testedBlock = true;
      continue;
    }

    seat.submit(pick(actions));
  }
  if (!acted) break; // game over / deadlock
}

ok(testedAttack, 'reached at least one declare-attackers choice');
ok(testedAttackWithCreature, 'reached a declare-attackers choice WITH a real attacker and declared it');
ok(testedBlock, 'reached a declare-blockers choice and answered it');

console.log(failures === 0 ? '\nALL PASS' : `\n${failures} FAILURE(S)`);
process.exit(failures === 0 ? 0 : 1);
