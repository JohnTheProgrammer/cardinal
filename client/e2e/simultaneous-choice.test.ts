// Batch 11 G: MTG mulligans are SEQUENTIAL in turn order (CR 103.4 — the
// starting player declares first), reverting batch 8 L's simultaneous reading
// FOR MTG ONLY. The `concurrent` choice machinery batch 8 built STAYS and is
// proven here against Hearthstone (whose mulligans ARE simultaneous). The MTG
// half asserts the sequential contract: the head seat answers, the queued seat
// gets NO submit offer for its own choice and renders the WAITING fallback.
//   npx tsx e2e/simultaneous-choice.test.ts   (headless tier member)
import { settleState, availableActions } from '@cardinal/engine/engine/index.js';
import { mtgDsl, buildMtgState, MTG_DECKS } from '@cardinal/engine/dsls/mtg/index.js';
import { hearthstoneDsl, buildHearthstoneState } from '@cardinal/engine/dsls/hearthstone/index.js';
import { HEARTHSTONE_DECKS, HS_HERO_POWERS } from '@cardinal/engine/dsls/hearthstone/decks.js';
import { renderableChoiceFor, chooserOf } from '../src/games/mtg/engine';

let failures = 0;
const ok = (c: boolean, l: string) => { console.log(`${c ? 'PASS' : 'FAIL'}  ${l}`); if (!c) failures++; };

// ── MTG: sequential (CR 103.4) ────────────────────────────────────────────────
{
  const raw = buildMtgState({ seed: 'simul-ui-1', decks: { player_1: [...MTG_DECKS[0]!.cards], player_2: [...MTG_DECKS[1]!.cards] } });
  const s = settleState(mtgDsl, raw).state;
  ok(s.fields.pending_choices.length === 2, 'MTG: both mulligans pend at boot (FIFO queue)');
  const head = s.fields.pending_choices[0]!;
  ok(chooserOf(head as never) === 'player_1', 'MTG: P1 (starting player) owns the FIFO head');

  const p1 = renderableChoiceFor(s as never, availableActions(mtgDsl, s, 'player_1') as never, 'player_1');
  ok(!!p1 && chooserOf(p1) === 'player_1', 'MTG: P1 renders its own mulligan');

  // P2 has NO submit offer for its queued choice (sequential — not concurrent),
  // and renderableChoiceFor therefore falls back to the HEAD (P1's), which the
  // controller turns into the "waiting to mulligan" prompt.
  const p2Actions = availableActions(mtgDsl, s, 'player_2');
  const p2OwnOffer = p2Actions.some(a => a.type === 'SUBMIT_CHOICE'
    && (a.payload as { choiceId?: string } | undefined)?.choiceId === s.fields.pending_choices[1]!.id);
  ok(!p2OwnOffer, "MTG: P2 gets NO offer for its queued mulligan while P1's pends (sequential)");
  const p2 = renderableChoiceFor(s as never, p2Actions as never, 'player_2');
  ok(!!p2 && p2.id === head.id, 'MTG: P2 falls back to the head → the waiting prompt');
}

// ── Hearthstone: simultaneous (the concurrent machinery stays proven) ─────────
{
  const raw = buildHearthstoneState({
    seed: 'simul-ui-hs',
    decks: { player_1: [...HEARTHSTONE_DECKS[0]!.cards], player_2: [...HEARTHSTONE_DECKS[1]!.cards] },
    heroPowers: { player_1: HS_HERO_POWERS[0]!.id, player_2: HS_HERO_POWERS[1]!.id },
  });
  const s = settleState(hearthstoneDsl, raw).state;
  const pending = s.fields.pending_choices ?? [];
  ok(pending.length === 2, 'HS: both mulligans pend at boot');
  const head = pending[0]!;
  const nonHead = pending.find((c: { id: string }) => c.id !== head.id)!;
  const nonHeadChooser = ((nonHead as { counters?: { chooser?: string } }).counters?.chooser) ?? '';
  const offers = availableActions(hearthstoneDsl, s, nonHeadChooser);
  const ownOffer = offers.some(a => a.type === 'SUBMIT_CHOICE'
    && (a.payload as { choiceId?: string } | undefined)?.choiceId === nonHead.id);
  ok(ownOffer, 'HS: the non-head seat CAN answer its own mulligan (concurrent machinery intact)');
}

console.log(failures === 0 ? 'ALL PASS' : `${failures} FAILURE(S)`);
process.exit(failures === 0 ? 0 : 1);
