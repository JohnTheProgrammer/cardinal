// Batch 8 L: SIMULTANEOUS mulligans — the engine posts both seats' openers at
// once and accepts answers in ANY order; the client must render EACH seat its
// OWN answerable choice instead of making the non-head seat wait on the head.
//   npx tsx e2e/simultaneous-choice.test.ts   (headless tier member)
import { settleState, availableActions } from '@cardinal/engine/engine/index.js';
import { mtgDsl, buildMtgState, MTG_DECKS } from '@cardinal/engine/dsls/mtg/index.js';
import { renderableChoiceFor, chooserOf } from '../src/games/mtg/engine';

let failures = 0;
const ok = (c: boolean, l: string) => { console.log(`${c ? 'PASS' : 'FAIL'}  ${l}`); if (!c) failures++; };

const raw = buildMtgState({ seed: 'simul-ui-1', decks: { player_1: [...MTG_DECKS[0]!.cards], player_2: [...MTG_DECKS[1]!.cards] } });
const s = settleState(mtgDsl, raw).state;
ok(s.fields.pending_choices.length === 2, 'both mulligans pend at boot');
const head = s.fields.pending_choices[0]!;
ok(chooserOf(head as never) === 'player_1', 'P1 owns the FIFO head');

// P1 sees its own (also the head)
const p1 = renderableChoiceFor(s as never, availableActions(mtgDsl, s, 'player_1') as never, 'player_1');
ok(!!p1 && chooserOf(p1) === 'player_1', 'P1 renders its own mulligan');
// P2 sees ITS OWN choice even though P1's is the head — the batch-8 L point
const p2 = renderableChoiceFor(s as never, availableActions(mtgDsl, s, 'player_2') as never, 'player_2');
ok(!!p2 && chooserOf(p2) === 'player_2' && p2.id !== head.id,
  "P2 renders its OWN mulligan while P1's is the head (simultaneous, not sequential)");
// a seat with no own choice falls back to the head (prior behavior)
console.log(failures === 0 ? 'ALL PASS' : `${failures} FAILURE(S)`);
process.exit(failures === 0 ? 0 : 1);
