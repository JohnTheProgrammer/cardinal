import { dispatch, availableActions } from '../engine/index.js';
import {
    hearthstoneDsl, createHearthstoneGame,
    HSCounters, HSFields, HSCardDef, HSEntityDef,
} from '../dsls/hearthstone/index.js';
import { greedyHearthstoneBot } from '../simulation/greedy.js';
import { MAGE_DECK, PALADIN_DECK } from '../dsls/hearthstone/decks.js';
import { GameState, GameAction } from '../engine/types.js';

// ─── availableActions parity vs a live Hearthstone game ──────────────────────
//
// The query half (availableActions) must agree with the verify half (dispatch)
// it is built from. Three properties, checked at EVERY decision point of full
// greedy games (HS is the second game keeping the engine seam honest — no client
// touched):
//   1. EQUIVALENCE — for each raw enumerate candidate, the action's own guard
//      accepts it IFF a real dispatch accepts it. This is the theorem that lets
//      availableActions filter by guard alone instead of dry-running: for a root
//      action, dispatch errors only when the external guard rejects.
//   2. availableActions === the raw candidates that pass their guard (no more,
//      no fewer — the engine filter does exactly what property 1 says it does).
//   3. COMPLETENESS — the move the greedy bot actually commits is always a member
//      of availableActions (the enumerator never misses a move that matters).

type HState = GameState<HSCounters, HSFields, HSCardDef, HSEntityDef>;

/** Raw candidates straight from every enumerate hook, pre guard-filter. */
function rawEnumerate(state: HState, playerId: string): GameAction[] {
    const out: GameAction[] = [];
    for (const def of Object.values(hearthstoneDsl.gameActions)) {
        if (def.enumerate) out.push(...def.enumerate(state, playerId));
    }
    return out;
}

/** The candidate's OWN guard verdict (what availableActions filters on). */
function guardPasses(state: HState, cand: GameAction): boolean {
    const def = hearthstoneDsl.gameActions[cand.type]!;
    return !def.guard || def.guard(state, cand, { origin: 'external' }) === true;
}

/** Assert the three parity properties for `playerId` in `state`. */
function assertParity(state: HState, playerId: string): void {
    const raw = rawEnumerate(state, playerId);
    // 1. guard verdict ≡ full-dispatch verdict, over the whole candidate space.
    for (const cand of raw) {
        const dispatchOk = dispatch(hearthstoneDsl, state, cand).error === undefined;
        expect(guardPasses(state, cand)).toBe(dispatchOk);
    }
    // 2. availableActions is exactly the guard-passing candidates.
    expect(availableActions(hearthstoneDsl, state, playerId))
        .toEqual(raw.filter(cand => guardPasses(state, cand)));
}

/** Play a full greedy-vs-greedy game, asserting parity at each realized move. */
function playAndCheck(seed: string): { turns: number; steps: number; over: boolean } {
    let state = createHearthstoneGame({ seed, decks: { P1: MAGE_DECK, P2: PALADIN_DECK } }).state;
    let steps = 0;
    while (!state.counters.game_over) {
        if (++steps > 5000) throw new Error('greedy game did not terminate');
        let acted = false;
        for (const pid of state.players) {
            const move = greedyHearthstoneBot(state, pid);
            if (!move) continue;
            // Parity at this decision point, then completeness on the realized move.
            assertParity(state, pid);
            expect(availableActions(hearthstoneDsl, state, pid)).toContainEqual(move);
            const res = dispatch(hearthstoneDsl, state, move);
            if (res.error) throw new Error(`greedy move rejected: ${res.error}`);
            state = res.state;
            acted = true;
            break;
        }
        if (!acted) throw new Error('no player has a legal move but the game is not over');
    }
    return { turns: state.turnState.turnNumber, steps, over: state.counters.game_over };
}

describe('availableActions — parity with dispatch over full Hearthstone games', () => {
    it('is deterministic in the seed', () => {
        expect(playAndCheck('enum-1')).toEqual(playAndCheck('enum-1'));
    });

    for (const seed of ['enum-1', 'enum-2', 'enum-3']) {
        it(`seed ${seed}: enumerate≡guard≡dispatch and greedy's move is always enumerated`, () => {
            const r = playAndCheck(seed);
            expect(r.over).toBe(true);
            expect(r.steps).toBeGreaterThan(10); // a real game happened, not an instant loss
        });
    }

    it('offers nothing to a player with no move (opponent\'s turn, no open choice)', () => {
        // Advance to a settled mid-turn state, then probe the non-active player.
        let state = createHearthstoneGame({ seed: 'enum-idle', decks: { P1: MAGE_DECK, P2: PALADIN_DECK } }).state;
        let steps = 0;
        // Resolve the opening mulligans so the game is past setup and into a turn.
        while ((state.fields.pending_choices || []).length > 0) {
            if (++steps > 50) throw new Error('mulligans did not clear');
            const pid = state.players.find(p =>
                (state.fields.pending_choices || []).some(c => (c.counters as unknown as Record<string, unknown>).chooser === p))!;
            const move = greedyHearthstoneBot(state, pid)!;
            const res = dispatch(hearthstoneDsl, state, move);
            if (res.error) throw new Error(res.error);
            state = res.state;
        }
        const idle = state.players.find(p => p !== state.turnState.activePlayerId)!;
        expect((state.fields.pending_choices || []).length).toBe(0);
        expect(availableActions(hearthstoneDsl, state, idle)).toEqual([]);
    });
});
