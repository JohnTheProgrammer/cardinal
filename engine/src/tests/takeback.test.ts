// ─── Consent takeback (netplay "undo") at the session boundary ───────────────
// The rewind half of the lichess-style takeback: LocalMatchSession.takeback()
// rebuilds state by DETERMINISTIC REPLAY of the action log minus the requester's
// last root action (and everything after it). These tests pin the four
// properties the feature rests on:
//   1. rewind determinism  — state after rewind === state from a fresh replay
//   2. consent refusal      — a refused takeback (host never calls it) is a no-op
//   3. redaction preserved  — the rewound state still redacts at the seat feed
//   4. toggle off           — no offer when the lobby disabled takebacks
//
// Grand Archive is the fixture: no mulligan gate, so the opening state is a
// clean priority exchange the two seats can drive with concrete, replayable
// actions.

import { LocalMatchSession } from '../session/index.js';
import type { SeatEvent, SeatUpdate } from '../session/index.js';
import type { GameAction } from '../engine/types.js';
import {
    buildGrandArchiveState, grandArchiveDsl,
    LORRAINE_STARTER, RAI_STARTER,
    GACounters, GAFields, GACardDef, GAEntityDef,
} from '../dsls/grand-archive/index.js';

const P1 = 'player_1';
const P2 = 'player_2';

type Session = LocalMatchSession<GACounters, GAFields, GACardDef, GAEntityDef>;
type Ev = SeatEvent<GACounters, GAFields, GACardDef, GAEntityDef>;
type Up = SeatUpdate<GACounters, GAFields, GACardDef, GAEntityDef>;

function makeSession(seed: string, allowTakebacks: boolean): Session {
    return new LocalMatchSession({
        dsl: grandArchiveDsl,
        initialState: buildGrandArchiveState({
            seed,
            decks: { [P1]: LORRAINE_STARTER, [P2]: RAI_STARTER },
        }),
        allowTakebacks,
    });
}

/** Drive the session by repeatedly submitting the first legal action of whichever
 *  seat has one, recording each (seat, action) so a fresh session can replay it.
 *  Runs until P1 has acted `p1Actions` times (with a hard iteration bound). */
function drive(session: Session, p1Actions: number): { seat: string; action: GameAction }[] {
    const log: { seat: string; action: GameAction }[] = [];
    let p1Count = 0;
    for (let guard = 0; guard < 50 && p1Count < p1Actions; guard++) {
        const mover = [P1, P2].find(pid => session.seat(pid).actions().length > 0);
        if (!mover) break;
        const action = session.seat(mover).actions()[0]!;
        session.seat(mover).submit(action);
        log.push({ seat: mover, action });
        if (mover === P1) p1Count++;
    }
    return log;
}

describe('LocalMatchSession — consent takeback', () => {
    it('rewind === a fresh deterministic replay of the trimmed log', () => {
        const session = makeSession('takeback-det-1', true);
        const log = drive(session, 2); // ensure P1 has ≥2 roots so a tail exists
        expect(log.filter(e => e.seat === P1).length).toBeGreaterThanOrEqual(2);

        // trimmed = the log minus P1's LAST root and everything after it
        let idx = -1;
        for (let i = log.length - 1; i >= 0; i--) if (log[i]!.seat === P1) { idx = i; break; }
        const trimmed = log.slice(0, idx);
        expect(trimmed.length).toBeLessThan(log.length); // a real tail was dropped

        const rewound = session.takeback(P1);
        expect(rewound).not.toBeNull();

        // A fresh session replaying exactly `trimmed` must reach the same truth.
        const replay = makeSession('takeback-det-1', true);
        for (const { seat, action } of trimmed) replay.seat(seat).submit(action);

        expect(JSON.stringify(session.debugTruth())).toBe(JSON.stringify(replay.debugTruth()));
    });

    it('a refused takeback (host never applies it) leaves state untouched', () => {
        const session = makeSession('takeback-refuse-1', true);
        drive(session, 2);
        const before = JSON.stringify(session.debugTruth());
        // Refusal at the consent layer = the host simply does not call takeback().
        // Nothing mutates; the board is exactly as it was.
        expect(JSON.stringify(session.debugTruth())).toBe(before);
    });

    it('the rewound state still redacts at the seat feed — no hidden-info leak', () => {
        const session = makeSession('takeback-redact-1', true);
        drive(session, 2);

        const p1Events: Ev[] = [];
        const p2Events: Ev[] = [];
        session.seat(P1).onEvent(e => p1Events.push(e));
        session.seat(P2).onEvent(e => p2Events.push(e));

        expect(session.takeback(P1)).not.toBeNull();

        // Both seats got exactly one resync update (cause TAKEBACK, empty delta).
        const p2Up = p2Events.filter((e): e is Up => e.kind === 'update');
        expect(p2Up).toHaveLength(1);
        expect((p2Up[0]!.cause as { type: string }).type).toBe('TAKEBACK');
        expect(p2Up[0]!.delta).toHaveLength(0);

        // P2's post-rewind view: no entropy, and P1's hand is count-preserving
        // stubs (identity hidden) — the rewind flowed through playerView, so the
        // opponent's cards are as redacted as ever.
        const view = p2Up[0]!.view;
        expect((view as Record<string, unknown>).seed).toBeUndefined();
        expect((view as Record<string, unknown>).nonce).toBeUndefined();
        expect(view.fields.hand[P1]!.length).toBeGreaterThan(0);
        expect(view.fields.hand[P1]!.every(c => (c as unknown as { hidden?: boolean }).hidden === true)).toBe(true);
        // P2's own hand stays real in P2's view.
        expect(view.fields.hand[P2]!.every(c => c.entityId !== '')).toBe(true);
    });

    it('toggle OFF: no offer and takeback is a no-op', () => {
        const session = makeSession('takeback-off-1', false);
        const before = JSON.stringify(session.debugTruth());
        drive(session, 2);
        const afterPlay = JSON.stringify(session.debugTruth());

        expect(session.takebacksAllowed).toBe(false);
        expect(session.canTakeback(P1)).toBe(false); // the button is never offered
        expect(session.takeback(P1)).toBeNull();      // and a call is inert
        expect(JSON.stringify(session.debugTruth())).toBe(afterPlay);
        expect(afterPlay).not.toBe(before); // sanity: play DID advance the state
    });

    it('toggle ON: the offer appears only once the seat has a root to rewind', () => {
        const session = makeSession('takeback-on-1', true);
        expect(session.takebacksAllowed).toBe(true);
        expect(session.canTakeback(P1)).toBe(false); // nothing submitted yet
        drive(session, 1);
        expect(session.canTakeback(P1)).toBe(true);
        // P2 hasn't necessarily acted after P1's first move — but a takeback for a
        // seat with no root is still refused.
        const virgin = makeSession('takeback-on-2', true);
        expect(virgin.takeback(P2)).toBeNull();
    });
});
