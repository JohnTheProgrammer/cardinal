// ─── Wire-contract goldens (deferred-strengthening item 4) ───────────────────
// Freezes the SEAT-FACING contract — everything a client ever receives — as
// reviewed snapshots, so no change to the wire surface can land silently:
//
//   1. STATIC: the interaction-shape table (choice template id → answerShape
//      kind). Clients key their widgets on this closed vocabulary; a kind
//      change re-wires a widget and must be a visible diff.
//   2. DYNAMIC: a scripted deterministic MTG match through LocalMatchSession,
//      snapshotting the exact JSON a seat receives at each contract beat —
//      initial redacted view, availableActions offers, per-seat SeatUpdate
//      events (cause / scrubbed delta / view / actions), and a pending choice
//      with its enumerated SUBMIT_CHOICE offers.
//
// The script drives seats ONLY through offered actions (the same rule the
// client and the Affordance-Completeness suite obey), so the golden also
// witnesses that the offer list is sufficient to play.
//
// If a snapshot shifts under an INTENDED contract change, regenerate with
// `npx jest -u src/tests/wire-contract-golden` IN THE SAME COMMIT and review
// the diff (the golden-canary rule). Never delete a snapshot to go green.

import { LocalMatchSession } from '@cardinal/engine/session/index.js';
import { mtgDsl, buildMtgState } from '../index.js';
import type { GameAction } from '@cardinal/engine/engine/types.js';

const P1 = 'player_1';
const P2 = 'player_2';

// Mono-card-ish decks so every seeded shuffle yields the same PLAYABLE hand
// shape (any 7 of island×6+opt×4 holds both an island and an opt).
const DECK_1 = ['island', 'island', 'island', 'island', 'island', 'island', 'opt', 'opt', 'opt', 'opt'];
const DECK_2 = ['mountain', 'mountain', 'mountain', 'mountain', 'mountain', 'mountain', 'mountain', 'mountain', 'mountain', 'mountain'];

function makeSession() {
    return new LocalMatchSession({
        dsl: mtgDsl,
        initialState: buildMtgState({ seed: 'wire-golden-1', decks: { [P1]: [...DECK_1], [P2]: [...DECK_2] } }),
    });
}

/** A seat's mulligan keep, driven off its own redacted view. */
function keepHand(session: ReturnType<typeof makeSession>, pid: string): void {
    const view = session.seat(pid).view() as any;
    const choice = view.fields.pending_choices.find((c: any) => c.counters.chooser === pid)!;
    session.seat(pid).submit({
        type: 'SUBMIT_CHOICE', playerId: pid,
        payload: { choiceId: choice.id, answer: { keep: true, bottom: [] } },
    });
}

/** Pass priority (via the OFFERED pass) until `until` is offered to `pid`. */
function advanceUntilOffered(session: ReturnType<typeof makeSession>, pid: string, until: (a: GameAction) => boolean): GameAction {
    for (let i = 0; i < 60; i++) {
        const hit = session.seat(pid).actions().find(until);
        if (hit) return hit;
        for (const p of session.players) {
            const pass = session.seat(p).actions().find(a => a.type === 'EXCHANGE_PRIORITY');
            if (pass) { session.seat(p).submit(pass); break; }
        }
    }
    throw new Error(`never offered to ${pid}`);
}

describe('wire-contract goldens — the seat-facing surface, frozen', () => {
    it('static: choice-template interaction-shape table', () => {
        const table: Record<string, string> = {};
        for (const def of Object.values((mtgDsl as any).cards) as any[]) {
            if (!(def.types ?? []).includes('choice')) continue;
            table[def.id] = def.answerShape?.kind ?? '<MISSING>';
        }
        const sorted = Object.fromEntries(Object.entries(table).sort(([a], [b]) => a.localeCompare(b)));
        expect(sorted).toMatchSnapshot();
    });

    it('dynamic: scripted match — every payload a seat receives', () => {
        const session = makeSession();
        const p1Events: unknown[] = [];
        const p2Events: unknown[] = [];
        session.seat(P1).onEvent(e => p1Events.push(e));
        session.seat(P2).onEvent(e => p2Events.push(e));

        // Beat 1 — pregame: the initial redacted view + offers (mulligans open).
        expect(session.seat(P1).view()).toMatchSnapshot('pregame: P1 redacted view');
        expect(session.seat(P1).actions()).toMatchSnapshot('pregame: P1 availableActions');

        // Beat 2 — P1 keeps: the SAME settle as seen from each chair. P1's
        // update carries its own information; P2's delta must be SCRUBBED
        // (blanked, never dropped — same length/order as the true journal).
        keepHand(session, P1);
        expect(p1Events.at(-1)).toMatchSnapshot('mulligan keep: update at P1 (own seat)');
        expect(p2Events.at(-1)).toMatchSnapshot('mulligan keep: update at P2 (opponent, scrubbed)');

        keepHand(session, P2);

        // Beat 3 — first main: the offer list a client builds affordances from.
        const playLand = advanceUntilOffered(session, P1, a => a.type === 'PLAY_LAND');
        expect(session.seat(P1).actions()).toMatchSnapshot('main1: P1 availableActions (offers)');

        // Beat 4 — play a land + cast Opt off the offers, resolve it: a pending
        // choice on the wire, with the host's enumerated SUBMIT_CHOICE offers.
        session.seat(P1).submit(playLand);
        const cast = session.seat(P1).actions().find(a => a.type === 'CAST_SPELL');
        if (!cast) throw new Error('no CAST_SPELL offered after playing the island');
        session.seat(P1).submit(cast);
        advanceUntilOffered(session, P1, a =>
            a.type === 'SUBMIT_CHOICE' && (a.payload as any)?.answer?.toBottom !== undefined);
        const choiceView = (session.seat(P1).view() as any).fields.pending_choices;
        expect(choiceView).toMatchSnapshot('opt resolved: pending choice in P1 view');
        expect(session.seat(P1).actions()).toMatchSnapshot('opt resolved: enumerated SUBMIT_CHOICE offers');

        // Beat 5 — the error surface: a rejected submit is a SeatError to the
        // submitting seat only.
        const before = p2Events.length;
        session.seat(P2).submit({ type: 'PLAY_LAND', playerId: P2, payload: { cardId: 'nonsense' } });
        expect(p2Events.length).toBe(before + 1);
        expect(p2Events.at(-1)).toMatchSnapshot('rejected submit: SeatError at P2');
    });
});
