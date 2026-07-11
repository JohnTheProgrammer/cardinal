// Global enumeration-soundness harness (Phase-3 whack-a-mole killer).
//
// Drives full greedy self-play games across several seeds on FULL TRUTH (the
// same drive the host's bot-drain uses — settle once, then dispatch each bot
// move and carry res.state forward) and, at every step, adds the two invariants
// the recurring MTG bugs violate:
//
//   1. SOUNDNESS  — every action availableActions() offers a seat dispatches
//                   cleanly (no offered-but-illegal move: the client can submit
//                   anything it is shown).
//   2. NO DEADLOCK — until game over, the greedy policy always has a move for
//                   some seat, and the game reaches a terminal winner.
//
// A thrown error anywhere (choice-policy gap, enumeration crash) also fails.
// Exercises the two real decklists in deep, seed-varied reachable states — the
// enumeration contract across a whole game, not just an opening snapshot.
//
// Coverage note: covers the ~40 cards in BLUE_TEMPO + RED_AGGRO. For-all-683
// runtime coverage needs broader curated decks (bounded by the greedy bot's
// choice-answer coverage) or a per-card castable-state probe — see Phase-3 notes.

import { availableActions, dispatch, settleState } from '../engine/index.js';
import { greedyMtgBot } from '../simulation/mtg-greedy.js';
import { mtgDsl, buildMtgState, BLUE_TEMPO, RED_AGGRO } from '../dsls/mtg/index.js';
import type { GameState } from '../engine/types.js';
import type { MtgCounters, MtgFields, MtgCardDef, MtgEntityDef } from '../dsls/mtg/index.js';

type MState = GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>;

const P1 = 'player_1';
const P2 = 'player_2';
const SEEDS = ['sound-1', 'sound-2', 'sound-3', 'sound-4'];
const STEP_CAP = 40000;

describe('MTG enumeration soundness across full self-play games', () => {
    it.each(SEEDS)('seed %s: every offered action is legal, no deadlock, reaches terminal', (seed) => {
        // settle once at the start; thereafter carry each dispatch's settled state
        // forward directly (mirrors LocalMatchSession.drainBots — never re-settle).
        let state: MState = settleState(mtgDsl, buildMtgState({
            seed, decks: { [P1]: [...BLUE_TEMPO], [P2]: [...RED_AGGRO] },
        })).state;

        // CONSERVATION (deferred item 2, batch-5 cleanup): the multiset of
        // DECK-ORIGIN cards is invariant for the whole game — deck cards move
        // zones but are never created or destroyed (tokens/abilities mint and
        // cease via PLACE/REMOVE; decklist cards may not). Catches the whole
        // "card vanished / duplicated" bug class generically, every step.
        const deckCensus = (st: MState): string => {
            const ids: string[] = [];
            const take = (arr?: { id: string }[]): void => { for (const c of arr ?? []) if (/_card_\d+$/.test(c.id)) ids.push(c.id); };
            for (const pid of [P1, P2]) {
                take(st.fields.hand[pid]); take(st.fields.deck[pid]);
                take(st.fields.graveyard[pid]); take(st.fields.exile[pid]);
                take(st.fields.battlefield[pid]);
            }
            take(st.fields.stack);
            return ids.sort().join(',');
        };
        const census0 = deckCensus(state);

        // CONSERVATION LAW 2 — mana-pool well-formedness (deferred item 2 tail):
        // every floating pool is a string of mana symbols; any underflow or
        // corrupt payment path shows up as a non-symbol character or leaks
        // through as garbage. Alphabet is the produceable set — extend it
        // deliberately if a new symbol ever becomes real, never loosen to '.*'.
        const POOLS = ['floating_mana', 'floating_mana_restricted', 'floating_mana_artifact',
            'floating_mana_legendary', 'floating_mana_combat', 'floating_mana_haste'] as const;
        const MANA_SYMBOLS = /^[WUBRGC]*$/;
        const checkPools = (st: MState, step: number): void => {
            for (const pid of [P1, P2]) {
                for (const pool of POOLS) {
                    const v = (st.counters as unknown as Record<string, Record<string, string>>)[pool]?.[pid] ?? '';
                    if (!MANA_SYMBOLS.test(v)) {
                        throw new Error(`seed ${seed} step ${step}: MANA CONSERVATION violated — ${pool}[${pid}]='${v}' is not a mana-symbol string`);
                    }
                }
            }
        };

        // CONSERVATION LAW 3 — life-change provenance (deferred item 2 tail):
        // each step's health movement must equal the sum of that step's
        // JOURNALED health writes — damage applied outside the journal (or
        // applied twice) is invisible to players and replays. Walk the delta's
        // MODIFY_COUNTER(health) entries from the pre-state values and demand
        // the post-state matches exactly.
        const checkLifeProvenance = (
            pre: Record<string, number>, delta: { type: string; payload?: Record<string, unknown> }[],
            post: MState, step: number,
        ): void => {
            const expected: Record<string, number> = { [P1]: pre[P1]!, [P2]: pre[P2]! };
            for (const a of delta) {
                if (a.type !== 'MODIFY_COUNTER' || a.payload?.counterId !== 'health') continue;
                const pid = a.payload.playerId as string;
                const op = a.payload.operation as string;
                const value = a.payload.value as number;
                if (!(pid in expected)) continue;
                // Journal shape of the life-loss chokepoint (index.ts replaceAction):
                // every NEGATIVE health add is journaled TWICE — the replaced
                // original (no marker) and the applied re-emission (`ll: true`).
                // Only the marked twin changes health; counting both would
                // double-book every point of damage.
                if (op === 'add' && value < 0 && a.payload.ll !== true) continue;
                if (op === 'add') expected[pid]! += value;
                else if (op === 'subtract') expected[pid]! -= value;
                else if (op === 'set') expected[pid] = value;
                else throw new Error(`seed ${seed} step ${step}: unknown health operation '${op}' — teach the provenance ledger`);
            }
            for (const pid of [P1, P2]) {
                const actual = post.counters.health[pid] ?? 0;
                if (actual !== expected[pid]) {
                    throw new Error(`seed ${seed} step ${step}: LIFE PROVENANCE violated for ${pid} — `
                        + `pre=${pre[pid]} journaled→${expected[pid]} but post=${actual} (a health write bypassed the journal or applied twice)`);
                }
            }
        };

        let steps = 0;
        for (; steps < STEP_CAP && !state.counters.game_over; steps++) {
            if (steps % 25 === 0) {
                const now = deckCensus(state);
                if (now !== census0) {
                    const a = new Set(census0.split(',')); const b = new Set(now.split(','));
                    const lost = [...a].filter(x => !b.has(x)); const gained = [...b].filter(x => !a.has(x));
                    throw new Error(`seed ${seed} step ${steps}: CONSERVATION violated — lost=[${lost.slice(0,5)}] gained=[${gained.slice(0,5)}]`);
                }
            }
            // (1) SOUNDNESS: every action offered to either seat must dispatch clean.
            for (const pid of [P1, P2]) {
                for (const offer of availableActions(mtgDsl, state, pid)) {
                    const r = dispatch(mtgDsl, state, offer);
                    if (r.error !== undefined) {
                        throw new Error(`seed ${seed} step ${steps}: offered ${offer.type} to ${pid} but dispatch rejected it: ${r.error}`);
                    }
                }
            }

            // (2) NO DEADLOCK: the greedy policy must have a move for some seat.
            const move = greedyMtgBot(state, P1) ?? greedyMtgBot(state, P2);
            if (move === null) {
                throw new Error(`seed ${seed} step ${steps}: no player has a legal move but the game is not over (deadlock)`);
            }

            const preHealth = { [P1]: state.counters.health[P1] ?? 0, [P2]: state.counters.health[P2] ?? 0 };
            const r = dispatch(mtgDsl, state, move);
            expect(r.error).toBeUndefined();
            state = r.state;
            checkPools(state, steps);
            checkLifeProvenance(preHealth, r.delta as { type: string; payload?: Record<string, unknown> }[], state, steps);
        }

        expect(state.counters.game_over).toBe(true);
        expect([P1, P2]).toContain(state.counters.winner);
        expect(steps).toBeLessThan(STEP_CAP);
    });
});
