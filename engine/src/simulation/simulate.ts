// ─── Hearthstone game simulation driver ───────────────────────────────────────
//
// A greedy, deterministic policy that plays a full game to a terminal state and
// returns the complete action delta. This is the "does it work end-to-end"
// harness on top of the pure engine + Hearthstone DSL — not part of the rules.

import { dispatch } from '../engine/index.js';
import {
    hearthstoneDsl, createHearthstoneGame,
    HSCounters, HSFields, HSCardDef, HSEntityDef,
    calculateAttack, heroAttackPower,
} from '../dsls/hearthstone/index.js';
import { GameState, GameAction } from '../engine/types.js';

type HState = GameState<HSCounters, HSFields, HSCardDef, HSEntityDef>;

// ─── Greedy policy ─────────────────────────────────────────────────────────────

/** Cards whose target should be a friendly character (buffs/heals/shields). All
 *  other targeted cards are treated as offensive (aimed at the enemy). */
const FRIENDLY_TARGETERS = new Set(['blessing_of_might', 'power_word_shield', 'hand_of_protection', 'holy_light']);

function opponent(state: HState, playerId: string): string {
    return state.players.find(p => p !== playerId)!;
}

/** Ordered target ids to try for a targeted card, best-first for its intent. */
function targetCandidates(state: HState, playerId: string, entityId: string): string[] {
    const enemy = opponent(state, playerId);
    const enemyMinions = (state.fields.battlefield[enemy] || []).map(m => m.id);
    const friendlyMinions = (state.fields.battlefield[playerId] || []).map(m => m.id);
    return FRIENDLY_TARGETERS.has(entityId)
        ? [...friendlyMinions, `hero_${playerId}`]
        : [`hero_${enemy}`, ...enemyMinions];
}

/**
 * Plays out a single player's turn greedily, then ends it. Every dispatched
 * action's delta is appended to `delta` so the caller accumulates the full log.
 */
function takeTurn(state: HState, playerId: string, delta: GameAction[]): HState {
    let s = state;
    // Dispatch an action; on success record its delta and advance, returning true.
    const run = (action: GameAction): boolean => {
        const res = dispatch(hearthstoneDsl, s, action);
        if (res.error) return false;
        delta.push(...res.delta);
        s = res.state;
        return true;
    };

    // Each successful step consumes a finite resource (a card, the hero power, or
    // an attack), so the turn terminates; the counter is a hard backstop.
    for (let guard = 0; guard < 500 && !s.counters.game_over; guard++) {
        if (playHighestCard(s, playerId, run)) continue;
        if (useHeroPower(s, playerId, run)) continue;
        if (makeAttack(s, playerId, run)) continue;
        break; // nothing productive left this turn
    }
    if (!s.counters.game_over) run({ type: 'HEARTHSTONE_END_TURN', playerId });
    return s;
}

/** Play the most expensive affordable card, trying legal targets in priority order. */
function playHighestCard(state: HState, playerId: string, run: (a: GameAction) => boolean): boolean {
    const mana = state.counters.mana[playerId] ?? 0;
    const hand = [...(state.fields.hand[playerId] || [])].sort((a, b) => b.cost - a.cost);
    for (const card of hand) {
        if (card.cost > mana) continue;
        const def = hearthstoneDsl.cards?.[card.entityId];
        const targets: (string | undefined)[] = def?.validateTarget ? targetCandidates(state, playerId, card.entityId) : [undefined];
        for (const targetId of targets) {
            const payload = targetId ? { cardId: card.id, targetId } : { cardId: card.id };
            if (run({ type: 'PLAY_CARD', playerId, payload })) return true;
        }
    }
    return false;
}

function useHeroPower(state: HState, playerId: string, run: (a: GameAction) => boolean): boolean {
    const power = state.counters.hero_power[playerId];
    if (!power || (state.counters.mana[playerId] ?? 0) < 2 || state.counters.hero_power_used[playerId]) return false;
    const payload = power === 'fireblast' ? { targetId: `hero_${opponent(state, playerId)}` } : {};
    return run({ type: 'USE_HERO_POWER', playerId, payload });
}

/** Make one attack (minion or weaponed hero) into the best legal target. */
function makeAttack(state: HState, playerId: string, run: (a: GameAction) => boolean): boolean {
    const enemy = opponent(state, playerId);
    const taunts = (state.fields.battlefield[enemy] || []).filter(m => hearthstoneDsl.cards?.[m.entityId]?.taunt).map(m => m.id);
    const defenderId = taunts[0] ?? `hero_${enemy}`;

    for (const m of state.fields.battlefield[playerId] || []) {
        if (!m.counters || m.counters.summoningSickness || m.counters.attacksThisTurn > 0) continue;
        if (calculateAttack(state, m) <= 0) continue;
        if (run({ type: 'DECLARE_ATTACK', playerId, payload: { attackerId: m.id, defenderId } })) return true;
    }
    if (heroAttackPower(state, playerId) > 0 && (state.counters.hero_attacks_this_turn[playerId] ?? 0) === 0) {
        if (run({ type: 'DECLARE_ATTACK', playerId, payload: { attackerId: `hero_${playerId}`, defenderId } })) return true;
    }
    return false;
}

// ─── Full game ─────────────────────────────────────────────────────────────────

export interface SimResult {
    /** Winning playerId, "draw", or "draw (turn limit)". */
    winner: string;
    turns: number;
    /** The complete ordered action log — setup plus every action of every turn. */
    delta: GameAction[];
    finalState: HState;
}

/**
 * Simulates a complete game between greedy players and returns the outcome plus
 * the full action delta. Fully deterministic in `seed`. Fatigue guarantees the
 * game ends even against passive play; `maxTurns` is a safety backstop.
 */
export function simulateGame(opts: {
    seed: string;
    decks: Record<string, string[]>;
    heroPowers?: Record<string, string>;
    maxTurns?: number;
}): SimResult {
    const { seed, decks, heroPowers, maxTurns = 200 } = opts;

    const setup = createHearthstoneGame({ seed, decks, ...(heroPowers ? { heroPowers } : {}) });
    let state = setup.state;
    const delta: GameAction[] = [...setup.delta];

    // Pregame: both players keep their dealt hands (policy: never mulligan).
    while (state.fields.pending_choices[0]?.entityId === 'mulligan') {
        const c = state.fields.pending_choices[0]!;
        const res = dispatch(hearthstoneDsl, state, {
            type: 'SUBMIT_CHOICE', playerId: (c.counters as unknown as Record<string, unknown>).chooser as string,
            payload: { choiceId: c.id, answer: { replace: [] } },
        });
        if (res.error) throw new Error(`mulligan(${(c.counters as unknown as Record<string, unknown>).chooser}): ${res.error}`);
        state = res.state;
        delta.push(...res.delta);
    }

    let turns = 0;

    while (!state.counters.game_over && turns < maxTurns) {
        const active = state.turnState.activePlayerId!;
        turns++;
        state = takeTurn(state, active, delta);
    }

    const winner = state.counters.winner || (turns >= maxTurns ? 'draw (turn limit)' : '');
    return { winner, turns, delta, finalState: state };
}

/** Renders a delta as human-readable lines, keyed off the turn/phase events. */
export function formatDelta(delta: GameAction[]): string[] {
    return delta.map(a => {
        const who = a.playerId ? ` ${a.playerId}` : '';
        const payload = a.payload && Object.keys(a.payload).length ? ` ${JSON.stringify(a.payload)}` : '';
        return `${a.type}${who}${payload}`;
    });
}
