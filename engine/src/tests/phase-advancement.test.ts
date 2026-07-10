import { createGameState, settleState, dispatch } from '../engine/index.js';
import { GameDefinition, GameState, GameAction } from '../engine/types.js';

// A DSL where entering `p2` runs a non-idempotent ADD and also enqueues a custom
// DSL action — exactly the shapes that the old duplicated phase-advancement
// drain mishandled (ADD applied twice; DSL action dropped).
interface C { ticks: number }
type F = Record<string, never>;
type S = GameState<C, F, { id: string }, { id: string }>;

const dsl: GameDefinition<C, F, { id: string }, { id: string }> = {
    counters: [{ id: 'ticks', name: 't', type: 'number', initialValue: 0, perPlayer: false }],
    fields: [],
    phases: {
        p1: { id: 'p1', name: 'p1', shouldAdvance: (_s, last) => last?.type === 'GO' },
        p2: {
            id: 'p2', name: 'p2', shouldAdvance: () => false,
            onEnter: () => [
                { type: 'MODIFY_COUNTER', payload: { counterId: 'ticks', operation: 'add', value: 1 } },
                { type: 'CUSTOM_TICK' },
            ],
        },
    },
    turns: { t: { id: 't', name: 't', phases: ['p1', 'p2'] } },
    gameActions: {
        GO: { id: 'GO', execute: () => [] },
        CUSTOM_TICK: {
            id: 'CUSTOM_TICK',
            execute: () => [{ type: 'MODIFY_COUNTER', payload: { counterId: 'ticks', operation: 'add', value: 10 } }],
        },
    },
    initialTurnId: 't',
    initialPhaseId: 'p1',
};

function settled(): S {
    const raw = createGameState<C, F, { id: string }, { id: string }>(dsl, 'seed', 1);
    return settleState(dsl, raw).state as S;
}

const countType = (delta: GameAction[], type: string) => delta.filter(a => a.type === type).length;

describe('phase advancement drain', () => {
    it('applies onEnter engine actions exactly once and executes enqueued DSL actions once', () => {
        const start = settled();
        expect(start.turnState.phaseId).toBe('p1');
        expect(start.counters.ticks).toBe(0);

        const res = dispatch(dsl, start, { type: 'GO' });
        expect(res.state.turnState.phaseId).toBe('p2');
        // onEnter ADD (+1, once) + custom DSL action (+10, once, not dropped) = 11.
        expect(res.state.counters.ticks).toBe(11);
    });

    it('logs each advancement action once (no delta duplication)', () => {
        const res = dispatch(dsl, settled(), { type: 'GO' });
        expect(countType(res.delta, 'CUSTOM_TICK')).toBe(1);
        expect(countType(res.delta, 'MOVE_TO_NEXT_PHASE')).toBe(1);
        // ticks is touched twice total (the +1 and the +10) — as distinct actions.
        expect(countType(res.delta, 'MODIFY_COUNTER')).toBe(2);
    });

    it('direct MOVE_TO_NEXT_PHASE dispatch resolves once and does not duplicate the delta', () => {
        const res = dispatch(dsl, settled(), { type: 'MOVE_TO_NEXT_PHASE' });
        expect(res.state.turnState.phaseId).toBe('p2');
        expect(res.state.counters.ticks).toBe(11);
        expect(countType(res.delta, 'CUSTOM_TICK')).toBe(1);
        expect(countType(res.delta, 'MOVE_TO_NEXT_PHASE')).toBe(1);
    });
});

// An unknown action type enqueued internally must throw, not vanish silently —
// otherwise a typo'd effect leaves the game in a half-resolved state. Engine
// lifecycle events (e.g. START_TURN) with no DSL handler remain benign no-ops.
describe('unknown queued actions are surfaced, not dropped', () => {
    function makeDsl(bogusFrom: 'onEnter' | 'execute'): GameDefinition<C, F, { id: string }, { id: string }> {
        const p2: GameDefinition<C, F, { id: string }, { id: string }>['phases'][string] = {
            id: 'p2', name: 'p2', shouldAdvance: () => false,
        };
        if (bogusFrom === 'onEnter') {
            p2.onEnter = () => [{ type: 'NOPE_TYPO' }];
        }
        return {
            counters: [{ id: 'ticks', name: 't', type: 'number', initialValue: 0, perPlayer: false }],
            fields: [],
            phases: {
                p1: { id: 'p1', name: 'p1', shouldAdvance: (_s, last) => last?.type === 'GO' },
                p2,
            },
            turns: { t: { id: 't', name: 't', phases: ['p1', 'p2'] } },
            gameActions: {
                GO: {
                    id: 'GO',
                    execute: () => bogusFrom === 'execute' ? [{ type: 'NOPE_TYPO' }] : [],
                },
            },
            initialTurnId: 't',
            initialPhaseId: 'p1',
        };
    }

    it('throws when a phase-entry hook enqueues an unknown type (advancement drain)', () => {
        const d = makeDsl('onEnter');
        const start = settleState(d, createGameState(d, 'seed', 1)).state;
        expect(() => dispatch(d, start, { type: 'GO' })).toThrow(/NOPE_TYPO' is unknown/);
    });

    it('throws when a DSL action returns an unknown type (main dispatch drain)', () => {
        const d = makeDsl('execute');
        const start = settleState(d, createGameState(d, 'seed', 1)).state;
        expect(() => dispatch(d, start, { type: 'GO' })).toThrow(/NOPE_TYPO' is unknown/);
    });

    it('leaves handler-less engine lifecycle events (START_TURN) as benign no-ops', () => {
        // The minimal DSL defines no START_TURN handler, yet setup emits START_TURN.
        // settleState must complete without throwing.
        const d = makeDsl('onEnter'); // onEnter only fires on p2 entry, not during setup
        expect(() => settleState(d, createGameState(d, 'seed', 1))).not.toThrow();
    });
});

// State-based actions must be swept even when the triggering effect came from a
// phase-entry hook during advancement — not deferred to the next dispatch.
describe('state-based actions after phase advancement', () => {
    interface DC { hp: number; deaths: number }
    type DS = GameState<DC, F, { id: string }, { id: string }>;

    const sbaDsl: GameDefinition<DC, F, { id: string }, { id: string }> = {
        counters: [
            { id: 'hp', name: 'hp', type: 'number', initialValue: 3, perPlayer: false },
            { id: 'deaths', name: 'deaths', type: 'number', initialValue: 0, perPlayer: false },
        ],
        fields: [],
        phases: {
            alive: { id: 'alive', name: 'alive', shouldAdvance: (_s, last) => last?.type === 'GO' },
            hurt: {
                id: 'hurt', name: 'hurt', shouldAdvance: () => false,
                onEnter: () => [{ type: 'MODIFY_COUNTER', payload: { counterId: 'hp', operation: 'add', value: -5 } }],
            },
        },
        turns: { t: { id: 't', name: 't', phases: ['alive', 'hurt'] } },
        gameActions: { GO: { id: 'GO', execute: () => [] } },
        // SBA: once hp hits 0, record a death (guarded so it settles after one pass).
        onStateSettled: (state) =>
            state.counters.hp <= 0 && state.counters.deaths === 0
                ? [{ type: 'MODIFY_COUNTER', payload: { counterId: 'deaths', operation: 'set', value: 1 } }]
                : [],
        initialTurnId: 't',
        initialPhaseId: 'alive',
    };

    it('sweeps a death caused by a phase onEnter within the same dispatch', () => {
        const raw = createGameState<DC, F, { id: string }, { id: string }>(sbaDsl, 'seed', 1);
        const start = settleState(sbaDsl, raw).state as DS;
        expect(start.turnState.phaseId).toBe('alive');
        expect(start.counters.deaths).toBe(0);

        const res = dispatch(sbaDsl, start, { type: 'GO' });
        expect(res.state.turnState.phaseId).toBe('hurt');
        expect(res.state.counters.hp).toBe(-2);   // 3 - 5, applied once
        expect(res.state.counters.deaths).toBe(1); // onStateSettled ran on the advancement result
    });
});
