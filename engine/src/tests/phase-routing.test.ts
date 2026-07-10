import { dispatch } from '../engine/index.js';

// PhaseDefinition.next — state-derived successor routing (spec: a phase may
// compute its successor instead of following the turn's phase-order index; a
// phase absent from every turn list — "detached" — is reachable only via some
// phase's next() and must route onward itself). Uses a synthetic DSL driven by
// forced MOVE_TO_NEXT_PHASE dispatches so each advance is observable.
//
// Turn list: a → b → end. Detached: d1, d2.
//   a.next    : counters.route (a phase id) or null → index order (b).
//   d1.next   : 'd2'   d2.next: 'b'   (the re-entrant-subroutine shape)
//   end.next  : counters.endRoute or null → natural turn wrap.

function makeDsl(overrides: { shouldAdvance?: Record<string, (s: any) => boolean> } = {}): any {
    const never = () => false;
    const sa = (id: string) => overrides.shouldAdvance?.[id] ?? never;
    return {
        counters: [], fields: [{ id: 'zone', name: 'Zone', isOrdered: false, perPlayer: false }],
        phases: {
            a: { id: 'a', name: 'A', shouldAdvance: sa('a'), next: (s: any) => s.counters.route ?? null },
            b: { id: 'b', name: 'B', shouldAdvance: sa('b') },
            end: { id: 'end', name: 'End', shouldAdvance: sa('end'), next: (s: any) => s.counters.endRoute ?? null },
            d1: { id: 'd1', name: 'D1', shouldAdvance: sa('d1'), next: () => 'd2' },
            d2: { id: 'd2', name: 'D2', shouldAdvance: sa('d2'), next: () => 'b' },
            // Detached and routeless — advancing it must throw, not wrap to phases[0].
            stray: { id: 'stray', name: 'Stray', shouldAdvance: sa('stray') },
            bad: { id: 'bad', name: 'Bad', shouldAdvance: sa('bad'), next: () => 'no_such_phase' },
        },
        turns: { t: { id: 't', name: 'T', phases: ['a', 'b', 'end'] } },
        gameActions: {},
    };
}

function makeState(phaseId: string, counters: Record<string, any> = {}): any {
    return {
        players: ['player_1', 'player_2'],
        counters,
        fields: { zone: [] },
        turnState: {
            activePlayerId: 'player_1', turnId: 't', phaseId,
            turnNumber: 1, playerTurnCounts: { player_1: 0, player_2: 0 },
        },
        effects: [], seed: 's', nonce: 0,
    };
}

const advance = (dsl: any, state: any) => dispatch(dsl, state, { type: 'MOVE_TO_NEXT_PHASE' });

describe('PhaseDefinition.next routing', () => {
    it('falls back to the declared phase order when next() returns null', () => {
        const res = advance(makeDsl(), makeState('a'));
        expect(res.error).toBeUndefined();
        expect(res.state.turnState.phaseId).toBe('b');
        expect(res.state.turnState.turnNumber).toBe(1);
    });

    it('routes to the phase id next() returns, as an in-turn transition', () => {
        const res = advance(makeDsl(), makeState('a', { route: 'd1' }));
        expect(res.error).toBeUndefined();
        expect(res.state.turnState.phaseId).toBe('d1');
        // In-turn: no turn bookkeeping, no END_TURN/START_TURN.
        expect(res.state.turnState.turnNumber).toBe(1);
        expect(res.state.turnState.activePlayerId).toBe('player_1');
        expect(res.delta.some(a => a.type === 'END_TURN' || a.type === 'START_TURN')).toBe(false);
        // The journal marker is the ordinary phase-change marker.
        const marker = res.delta.find(a => a.type === 'MOVE_TO_NEXT_PHASE' && a.payload?.phaseId === 'd1');
        expect(marker).toBeDefined();
    });

    it('lets a detached phase route onward and back into the turn list', () => {
        let res = advance(makeDsl(), makeState('a', { route: 'd1' }));
        res = advance(makeDsl(), res.state);
        expect(res.state.turnState.phaseId).toBe('d2');
        res = advance(makeDsl(), res.state);
        expect(res.state.turnState.phaseId).toBe('b');
        // Back on the list, index order resumes.
        res = advance(makeDsl(), res.state);
        expect(res.state.turnState.phaseId).toBe('end');
        expect(res.state.turnState.turnNumber).toBe(1);
    });

    it('auto-advances through a routed detour in one dispatch (shouldAdvance chain)', () => {
        const dsl = makeDsl({ shouldAdvance: { d1: () => true, d2: () => true } });
        const res = advance(dsl, makeState('a', { route: 'd1' }));
        expect(res.error).toBeUndefined();
        // Forced advance lands in d1; d1/d2 auto-advance straight through to b.
        const visited = res.delta.filter(a => a.type === 'MOVE_TO_NEXT_PHASE').map(a => a.payload?.phaseId);
        expect(visited).toEqual(['d1', 'd2', 'b']);
        expect(res.state.turnState.phaseId).toBe('b');
        expect(res.state.turnState.turnNumber).toBe(1);
    });

    it('overrides the natural wrap at the end of the phase list (in-turn)', () => {
        const res = advance(makeDsl(), makeState('end', { endRoute: 'a' }));
        expect(res.state.turnState.phaseId).toBe('a');
        expect(res.state.turnState.turnNumber).toBe(1);
        expect(res.state.turnState.activePlayerId).toBe('player_1');
        expect(res.delta.some(a => a.type === 'END_TURN')).toBe(false);
    });

    it('wraps the turn normally when the last phase routes null', () => {
        const res = advance(makeDsl(), makeState('end'));
        expect(res.state.turnState.phaseId).toBe('a');
        expect(res.state.turnState.turnNumber).toBe(2);
        expect(res.state.turnState.activePlayerId).toBe('player_2');
        expect(res.delta.some(a => a.type === 'END_TURN')).toBe(true);
        expect(res.delta.some(a => a.type === 'START_TURN')).toBe(true);
    });

    it('throws when next() returns an undefined phase id', () => {
        expect(() => advance(makeDsl(), makeState('bad'))).toThrow(/unknown phase 'no_such_phase'/);
    });

    it('throws when a detached phase has no route', () => {
        expect(() => advance(makeDsl(), makeState('stray'))).toThrow(/Detached phase 'stray'/);
    });
});
