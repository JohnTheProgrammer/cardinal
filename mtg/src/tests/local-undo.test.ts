// ─── Local legal undo (deferred-strengthening item 6b) ───────────────────────
// Arena-style consent-free undo: a seat may instantly rewind its own most
// recent root action iff the session PROVES it information-neutral and
// consequence-free — journal is raw counter writes only (DSL entries are pure
// nodes), no randomness consumed, equally visible to every seat, no later root
// action built on it, and its type isn't game-vetoed (localUndoExclude).
// Origin: the 2026-07-10 dogfood accidental land tap. The canonical YES is
// tapping a land for mana that hasn't been spent; the canonical NOs are a cast
// (entities moved), a draw (randomness + hidden info), and a priority pass
// (journal-neutral but strategically meaningful — excluded by config).

import { LocalMatchSession } from '@cardinal/engine/session/index.js';
import { mtgDsl, buildMtgState } from '../index.js';
import type { GameAction } from '@cardinal/engine/engine/types.js';

const P1 = 'player_1';
const P2 = 'player_2';
const DECK_1 = ['island', 'island', 'island', 'island', 'island', 'island', 'opt', 'opt', 'opt', 'opt'];
const DECK_2 = ['mountain', 'mountain', 'mountain', 'mountain', 'mountain', 'mountain', 'mountain', 'mountain', 'mountain', 'mountain'];

function makeSession(exclude?: Set<string>) {
    return new LocalMatchSession({
        dsl: mtgDsl,
        initialState: buildMtgState({ seed: 'local-undo-1', decks: { [P1]: [...DECK_1], [P2]: [...DECK_2] } }),
        ...(exclude ? { localUndoExclude: exclude } : {}),
    });
}

function keepHand(session: ReturnType<typeof makeSession>, pid: string): void {
    const view = session.seat(pid).view() as any;
    const choice = view.fields.pending_choices.find((c: any) => c.counters.chooser === pid)!;
    session.seat(pid).submit({
        type: 'SUBMIT_CHOICE', playerId: pid,
        payload: { choiceId: choice.id, answer: { keep: true, bottom: [] } },
    });
}

/** Advance (via offered passes) until `until` is offered to `pid`; return it. */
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

/** A session advanced to P1's first main with a land already played. */
function atMainWithLand(exclude?: Set<string>) {
    const session = makeSession(exclude);
    keepHand(session, P1);
    keepHand(session, P2);
    const playLand = advanceUntilOffered(session, P1, a => a.type === 'PLAY_LAND');
    session.seat(P1).submit(playLand);
    return session;
}

describe('local legal undo — the neutrality proof at the session boundary', () => {
    it('YES: tapping a land for unspent mana undoes instantly and restores the exact state', () => {
        const session = atMainWithLand();
        const tap = session.seat(P1).actions().find(a => a.type === 'ACTIVATE_MANA_ABILITY');
        expect(tap).toBeDefined();

        const before = { p1: JSON.stringify(session.seat(P1).view()), p2: JSON.stringify(session.seat(P2).view()) };
        session.seat(P1).submit(tap!);
        expect(JSON.stringify(session.seat(P1).view())).not.toBe(before.p1); // the tap DID something

        expect(session.canLocalUndo(P1)).toBe(true);
        expect(session.canLocalUndo(P2)).toBe(false); // not P2's action

        const undone = session.localUndo(P1);
        expect(undone?.type).toBe('ACTIVATE_MANA_ABILITY');
        // Byte-identical restoration, at every seat.
        expect(JSON.stringify(session.seat(P1).view())).toBe(before.p1);
        expect(JSON.stringify(session.seat(P2).view())).toBe(before.p2);

        // The undone action is still legal — tap again, play on.
        const again = session.seat(P1).actions().find(a => a.type === 'ACTIVATE_MANA_ABILITY');
        expect(again).toBeDefined();
        session.seat(P1).submit(again!);
        expect(session.canLocalUndo(P1)).toBe(true);
    });

    it('NO: a cast (entities placed on the stack) never qualifies', () => {
        const session = atMainWithLand();
        const cast = session.seat(P1).actions().find(a => a.type === 'CAST_SPELL');
        expect(cast).toBeDefined();
        session.seat(P1).submit(cast!);
        expect(session.canLocalUndo(P1)).toBe(false);
        expect(session.localUndo(P1)).toBeNull();
    });

    it('NO: a land play (zone move) never qualifies', () => {
        const session = atMainWithLand(); // last root IS the PLAY_LAND
        expect(session.canLocalUndo(P1)).toBe(false);
    });

    it('NO: once another root action lands on top, the tap is no longer undoable', () => {
        const session = atMainWithLand();
        const tap = session.seat(P1).actions().find(a => a.type === 'ACTIVATE_MANA_ABILITY')!;
        session.seat(P1).submit(tap);
        expect(session.canLocalUndo(P1)).toBe(true);
        const pass = session.seat(P1).actions().find(a => a.type === 'EXCHANGE_PRIORITY')!;
        session.seat(P1).submit(pass); // a later root (P1's own) buries the tap
        expect(session.canLocalUndo(P2)).toBe(false); // opponent can't undo it either
        // and the tap itself is unreachable — only the LAST root is considered.
        expect(session.localUndo(P1)?.type ?? null).not.toBe('ACTIVATE_MANA_ABILITY');
    });

    it('NO: a game-vetoed type (EXCHANGE_PRIORITY) is refused even when journal-neutral', () => {
        const session = atMainWithLand(new Set(['EXCHANGE_PRIORITY']));
        const pass = session.seat(P1).actions().find(a => a.type === 'EXCHANGE_PRIORITY')!;
        session.seat(P1).submit(pass);
        expect(session.canLocalUndo(P1)).toBe(false);
        expect(session.localUndo(P1)).toBeNull();
    });

    it('needs no allowTakebacks: undo works in a session with takebacks off', () => {
        const session = atMainWithLand(); // allowTakebacks defaults to false
        expect(session.takebacksAllowed).toBe(false);
        const tap = session.seat(P1).actions().find(a => a.type === 'ACTIVATE_MANA_ABILITY')!;
        session.seat(P1).submit(tap);
        expect(session.takeback(P1)).toBeNull(); // consent path is gated off…
        expect(session.localUndo(P1)?.type).toBe('ACTIVATE_MANA_ABILITY'); // …the legal undo is not
    });
});
