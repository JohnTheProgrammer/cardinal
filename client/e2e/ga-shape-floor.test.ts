// Real-engine proof that the GA shape floor is submittable: drives an actual
// LocalMatchSession (both seats, offer-driven policy) and, at EVERY pending
// choice reached, asserts (1) the template's declared answerShape has a covered
// widget kind, and (2) the generic floor — the FIRST enumerated SUBMIT_CHOICE
// offer — is ACCEPTED by the host (no error event). This is the client mirror of
// the engine's STALL==0 conformance, exercised through the exact data the shape
// overlay consumes.  Run:  npx tsx e2e/ga-shape-floor.test.ts
import { LocalMatchSession } from '@cardinal/engine/session/index.js';
import { createGameState } from '@cardinal/engine/engine/index.js';
import { grandArchiveDsl, LORRAINE_STARTER, RAI_STARTER } from '@cardinal/engine/dsls/grand-archive/index.js';
import type { GameAction } from '@cardinal/engine/engine/types.js';
import { SHAPE_WIDGET_KINDS } from '../src/ui/shapes/kinds.ts';

let failures = 0;
const ok = (c: boolean, l: string): void => { if (!c) { console.log('FAIL ', l); failures++; } };

const P1 = 'player_1', P2 = 'player_2';
const cards = (grandArchiveDsl as any).cards as Record<string, any>;
const shapeOf = (entityId: string) => cards[entityId]?.answerShape ?? { kind: 'enumerable' };
const answerOf = (a: GameAction): Record<string, unknown> => ((a.payload ?? {}).answer ?? {}) as Record<string, unknown>;

let seatsSeen = 0, choicesSeen = 0;
const shapeKinds = new Set<string>();

for (const seed of ['ga-floor-1', 'ga-floor-2', 'ga-floor-3']) {
  const raw = createGameState(grandArchiveDsl as any, seed, 2, {
    [P1]: { decks: { main: [...LORRAINE_STARTER.main], material: [...LORRAINE_STARTER.material] } },
    [P2]: { decks: { main: [...RAI_STARTER.main], material: [...RAI_STARTER.material] } },
  } as any);
  const session = new LocalMatchSession({ dsl: grandArchiveDsl as any, initialState: raw, bots: {}, maxBotActions: 8000 });
  const errors: Record<string, string[]> = { [P1]: [], [P2]: [] };
  for (const pid of [P1, P2]) session.seat(pid).onEvent(e => { if (e.kind === 'error') errors[pid]!.push(e.message); });

  // Offer-driven play-out: whoever is acting resolves choices via the FLOOR
  // (first SUBMIT_CHOICE offer), else takes a develop/pass action.
  for (let step = 0; step < 4000; step++) {
    let acted = false;
    for (const pid of [P1, P2]) {
      const seat = session.seat(pid);
      const view: any = seat.view();
      if (view.counters?.game_over) { step = 4000; break; }
      const actions = seat.actions();
      if (actions.length === 0) continue;

      const choice = view.fields.pending_choices?.[0];
      const isChooser = choice && (choice.counters?.chooser === pid);
      if (isChooser) {
        const offers = actions.filter(a => a.type === 'SUBMIT_CHOICE'
          && (a.payload as any)?.choiceId === choice.id);
        if (offers.length > 0) {
          const shape = shapeOf(choice.entityId);
          ok(SHAPE_WIDGET_KINDS.includes(shape.kind),
            `${seed}: choice '${choice.entityId}' shape '${shape.kind}' has a widget`);
          shapeKinds.add(shape.kind);
          choicesSeen++;
          const before = errors[pid]!.length;
          seat.submit(offers[0]!); // THE FLOOR: submit the first enumerated offer
          ok(errors[pid]!.length === before,
            `${seed}: floor answer for '${choice.entityId}' accepted (${answerOf(offers[0]!) && JSON.stringify(answerOf(offers[0]!))})`);
          acted = true;
          break;
        }
      }
      // otherwise develop: prefer a concrete action over passing, to progress.
      const pass = actions.find(a => a.type === 'EXCHANGE_PRIORITY' || a.type === 'PASS_PRIORITY');
      const doer = actions.find(a => a.type !== 'EXCHANGE_PRIORITY' && a.type !== 'PASS_PRIORITY'
        && a.type !== 'SUBMIT_CHOICE') ?? pass;
      if (doer) { seat.submit(doer); acted = true; break; }
    }
    if (!acted) break;
  }
  seatsSeen++;
}

ok(seatsSeen === 3, `played ${seatsSeen}/3 games`);
ok(choicesSeen > 0, `reached ${choicesSeen} pending choices across the games`);
console.log(`\nGA floor: ${choicesSeen} choices across ${seatsSeen} games; shape kinds exercised: ${[...shapeKinds].sort().join(', ')}`);
console.log(failures === 0 ? 'ALL PASS' : `${failures} FAIL`);
process.exit(failures > 0 ? 1 : 0);
