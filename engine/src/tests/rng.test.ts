import { createGameState, settleState, dispatch, drawRandom, drawRandomDuringSetup, shuffle } from '../engine/index.js';
import { GameDefinition, GameAction, GameState, RANDOM_RESULT_KEY } from '../engine/types.js';

// ─── Minimal DSL exercising the GENERATE_RANDOM engine action ──────────────────
//
// `ROLL` is a normal DSL action that enqueues GENERATE_RANDOM, forwarding a spec
// (and optional count) supplied on its own payload and naming `RECORD` as the
// follow-up. The engine injects the roll into RECORD's payload at `_random`;
// RECORD then does ordinary DSL work with it — writing a single numeric result
// into the `last` counter. This mirrors the intended real-world pattern: decide
// → roll → act on the roll, with the value flowing purely through the queue.

interface RngCounters {
    last: number;
}
type RngFields = Record<string, never>;
interface RngCard { id: string }
interface RngEntity { id: string }

type RngState = GameState<RngCounters, RngFields, RngCard, RngEntity>;

const rngDsl: GameDefinition<RngCounters, RngFields, RngCard, RngEntity> = {
    counters: [{ id: 'last', name: 'Last Roll', type: 'number', initialValue: 0, perPlayer: false }],
    fields: [],
    phases: {
        main: { id: 'main', name: 'Main', shouldAdvance: () => false },
    },
    turns: { turn: { id: 'turn', name: 'Turn', phases: ['main'] } },
    gameActions: {
        ROLL: {
            id: 'ROLL',
            execute: (_state: RngState, action: GameAction) => [
                {
                    type: 'GENERATE_RANDOM',
                    payload: {
                        spec: action.payload!.spec,
                        count: action.payload!.count,
                        then: { type: 'RECORD', payload: {} },
                    },
                },
            ],
        },
        RECORD: {
            id: 'RECORD',
            execute: (_state: RngState, action: GameAction) => {
                const value = action.payload![RANDOM_RESULT_KEY];
                if (typeof value === 'number') {
                    return [{ type: 'MODIFY_COUNTER', payload: { counterId: 'last', operation: 'set', value } }];
                }
                return [];
            },
        },
    },
    initialTurnId: 'turn',
    initialPhaseId: 'main',
};

function newGame(seed: string): RngState {
    const raw = createGameState<RngCounters, RngFields, RngCard, RngEntity>(rngDsl, seed, 1);
    return settleState(rngDsl, raw).state;
}

const roll = (state: RngState, payload: Record<string, unknown>) =>
    dispatch(rngDsl, state, { type: 'ROLL', playerId: 'player_1', payload });

const INT_1_6 = { mode: 'int' as const, min: 1, max: 6 };

describe('GENERATE_RANDOM engine action', () => {
    it('is a pure function of seed + nonce (matches drawRandom)', () => {
        const state = newGame('alpha');
        expect(state.nonce).toBe(0);

        const result = roll(state, { spec: INT_1_6 });
        expect(result.error).toBeUndefined();
        expect(result.state.counters.last).toBe(drawRandom('alpha', 0, INT_1_6));
    });

    it('produces identical results for identical seeds and advances the nonce by one', () => {
        const a = roll(newGame('same'), { spec: INT_1_6 });
        const b = roll(newGame('same'), { spec: INT_1_6 });
        expect(a.state.counters.last).toBe(b.state.counters.last);
        expect(a.state.nonce).toBe(1);
        expect(b.state.nonce).toBe(1);
    });

    it('keeps int draws within the inclusive range', () => {
        // Sweep many seeds; every roll must land in [1, 6].
        for (let i = 0; i < 200; i++) {
            const value = roll(newGame(`seed-${i}`), { spec: INT_1_6 }).state.counters.last;
            expect(value).toBeGreaterThanOrEqual(1);
            expect(value).toBeLessThanOrEqual(6);
        }
    });

    it('float mode yields a value in [0, 1)', () => {
        const spec = { mode: 'float' as const };
        const value = roll(newGame('beta'), { spec }).state.counters.last;
        expect(value).toBe(drawRandom('beta', 0, spec));
        expect(value).toBeGreaterThanOrEqual(0);
        expect(value).toBeLessThan(1);
    });

    it('delivers the roll to the follow-up action at _random (continuation injection)', () => {
        const result = roll(newGame('gamma'), { spec: INT_1_6 });
        const recorded = result.delta.find(a => a.type === 'RECORD');
        expect(recorded).toBeDefined();
        expect(recorded!.payload![RANDOM_RESULT_KEY]).toBe(drawRandom('gamma', 0, INT_1_6));
    });

    it('sequential rolls consume independent nonces', () => {
        const state = newGame('delta');
        const first = roll(state, { spec: INT_1_6 });
        const second = roll(first.state, { spec: INT_1_6 });

        expect(first.state.nonce).toBe(1);
        expect(second.state.nonce).toBe(2);
        // The second draw is seeded from nonce 1, not a repeat of nonce 0.
        expect(second.state.counters.last).toBe(drawRandom('delta', 1, INT_1_6));
    });

    it('with count set, delivers an array of that length and advances the nonce accordingly', () => {
        const result = roll(newGame('epsilon'), { spec: INT_1_6, count: 3 });
        const recorded = result.delta.find(a => a.type === 'RECORD');
        const values = recorded!.payload![RANDOM_RESULT_KEY] as number[];

        expect(Array.isArray(values)).toBe(true);
        expect(values).toEqual([
            drawRandom('epsilon', 0, INT_1_6),
            drawRandom('epsilon', 1, INT_1_6),
            drawRandom('epsilon', 2, INT_1_6),
        ]);
        expect(result.state.nonce).toBe(3);
    });

    it('with count set, always delivers an array even for a single draw', () => {
        const result = roll(newGame('zeta'), { spec: INT_1_6, count: 1 });
        const recorded = result.delta.find(a => a.type === 'RECORD');
        expect(recorded!.payload![RANDOM_RESULT_KEY]).toEqual([drawRandom('zeta', 0, INT_1_6)]);
    });

    it('rejects a malformed request', () => {
        const state = newGame('eta');
        expect(() => roll(state, { spec: undefined })).toThrow(/missing 'spec'/);
        expect(() => roll(state, { spec: { mode: 'int', min: 6, max: 1 } })).toThrow(/max >= min/);
        expect(() => roll(state, { spec: INT_1_6, count: 0 })).toThrow(/positive integer/);
    });
});

// ─── Setup-time randomness (drawRandomDuringSetup / shuffle) ────────────────────

describe('setup RNG', () => {
    it('drawRandomDuringSetup returns the draw and advances the nonce by one', () => {
        const r = drawRandomDuringSetup('seed', 7, INT_1_6);
        expect(r.value).toBe(drawRandom('seed', 7, INT_1_6));
        expect(r.nonce).toBe(8);
    });

    it('shuffle is a deterministic permutation that advances the nonce by length - 1 without mutating input', () => {
        const input = [1, 2, 3, 4, 5, 6, 7, 8];
        const a = shuffle('deck', 0, input);
        const b = shuffle('deck', 0, input);

        expect(a.shuffled).toEqual(b.shuffled);                         // deterministic
        expect(a.nonce).toBe(input.length - 1);                         // one draw per swap
        expect([...a.shuffled].sort((x, y) => x - y)).toEqual(input);   // a permutation
        expect(input).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);               // input untouched
    });

    it('does not consume the nonce for trivial arrays', () => {
        expect(shuffle('deck', 5, []).nonce).toBe(5);
        expect(shuffle('deck', 5, ['x']).nonce).toBe(5);
    });

    it('threads the advanced nonce through onSetup so later GENERATE_RANDOM does not collide', () => {
        const SETUP_DECK = ['a', 'b', 'c', 'd', 'e']; // 5 elements → 4 setup draws (nonces 0..3)
        const dsl: GameDefinition<{ last: number }, Record<string, never>, { id: string }, { id: string }> = {
            counters: [{ id: 'last', name: 'last', type: 'number', initialValue: 0, perPlayer: false }],
            fields: [],
            phases: { main: { id: 'main', name: 'main', shouldAdvance: () => false } },
            turns: { t: { id: 't', name: 't', phases: ['main'] } },
            gameActions: {
                ROLL: {
                    id: 'ROLL',
                    execute: (_s, a) => [{
                        type: 'GENERATE_RANDOM',
                        payload: { spec: a.payload!.spec, then: { type: 'RECORD', payload: {} } },
                    }],
                },
                RECORD: {
                    id: 'RECORD',
                    execute: (_s, a) => {
                        const v = a.payload![RANDOM_RESULT_KEY];
                        return typeof v === 'number'
                            ? [{ type: 'MODIFY_COUNTER', payload: { counterId: 'last', operation: 'set', value: v } }]
                            : [];
                    },
                },
            },
            // Setup shuffles a deck and persists the advanced nonce.
            setup: {
                onSetup: (state) => {
                    const { nonce } = shuffle(state.seed, state.nonce, SETUP_DECK);
                    return { ...state, nonce };
                },
            },
            initialTurnId: 't',
            initialPhaseId: 'main',
        };

        const raw = createGameState(dsl, 'game-seed', 1);
        const start = settleState(dsl, raw).state;
        expect(start.nonce).toBe(SETUP_DECK.length - 1); // setup consumed nonces 0..3, cursor at 4

        // The first in-game roll must draw from nonce 4 — not reuse a setup draw.
        const res = dispatch(dsl, start, { type: 'ROLL', playerId: 'player_1', payload: { spec: INT_1_6 } });
        expect(res.state.counters.last).toBe(drawRandom('game-seed', 4, INT_1_6));
    });
});
