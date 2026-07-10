// ─── Stepwise greedy Hearthstone policy (a session BotDriver) ────────────────
// The same policy as simulate.ts's whole-turn driver, exposed one action at a
// time so a match host can interleave it with human seats and clients can
// pace each move. Candidates are validated by dry-run dispatch, so a returned
// action always commits. Deliberately independent of simulate.ts — the golden
// tests lock that file's exact trajectory.

import { dispatch } from '../engine/index.js';
import type { GameAction, GameState } from '../engine/types.js';
import type { BotDriver } from '../session/types.js';
import {
    hearthstoneDsl,
    calculateAttack,
    heroAttackPower,
    HSCounters, HSFields, HSCardDef, HSEntityDef,
} from '../dsls/hearthstone/index.js';

type HState = GameState<HSCounters, HSFields, HSCardDef, HSEntityDef>;

/** Cards whose target should be a friendly character (buffs/heals/shields). */
const FRIENDLY_TARGETERS = new Set(['blessing_of_might', 'power_word_shield', 'hand_of_protection', 'holy_light']);

function opponent(state: HState, playerId: string): string {
    return state.players.find(p => p !== playerId)!;
}

function targetCandidates(state: HState, playerId: string, entityId: string): string[] {
    const enemy = opponent(state, playerId);
    const enemyMinions = (state.fields.battlefield[enemy] || []).map(m => m.id);
    const friendlyMinions = (state.fields.battlefield[playerId] || []).map(m => m.id);
    return FRIENDLY_TARGETERS.has(entityId)
        ? [...friendlyMinions, `hero_${playerId}`]
        : [`hero_${enemy}`, ...enemyMinions];
}

/**
 * Greedy Hearthstone bot. Mulligan policy: throw back everything costing 5+
 * (dig for a curve). Turn policy: most expensive affordable card, hero power,
 * attacks (taunt first, else face), end turn. Returns null when it is not
 * this player's move.
 */
export const greedyHearthstoneBot: BotDriver<HSCounters, HSFields, HSCardDef, HSEntityDef> = (state, playerId) => {
    if (state.counters.game_over) return null;
    const legal = (a: GameAction): boolean => dispatch(hearthstoneDsl, state, a).error === undefined;

    // 1. answer own pending choices (mulligan is concurrent — answer any time)
    const myChoice = (state.fields.pending_choices || []).find(
        c => (c.counters as unknown as Record<string, unknown>)?.chooser === playerId
    );
    if (myChoice) {
        if (myChoice.entityId === 'mulligan') {
            const hand = state.fields.hand[playerId] || [];
            const replace = hand.filter(c => c.cost >= 5 && c.entityId !== 'the_coin').map(c => c.id);
            const answer: GameAction = {
                type: 'SUBMIT_CHOICE', playerId,
                payload: { choiceId: myChoice.id, answer: { replace } },
            };
            if (legal(answer)) return answer;
        }
        // unknown choice template: keep the game alive with a decline-shaped answer
        const decline: GameAction = {
            type: 'SUBMIT_CHOICE', playerId,
            payload: { choiceId: myChoice.id, answer: {} },
        };
        return legal(decline) ? decline : null;
    }

    // choices freeze the game for everyone else; not our move while any are open
    if ((state.fields.pending_choices || []).length > 0) return null;
    if (state.turnState.activePlayerId !== playerId) return null;
    if (state.turnState.phaseId !== 'main') return null;

    // 2. play the most expensive affordable card
    const mana = state.counters.mana[playerId] ?? 0;
    const hand = [...(state.fields.hand[playerId] || [])].sort((a, b) => b.cost - a.cost);
    for (const card of hand) {
        if (card.cost > mana) continue;
        const def = hearthstoneDsl.cards?.[card.entityId];
        const targets: (string | undefined)[] = def?.validateTarget
            ? targetCandidates(state, playerId, card.entityId)
            : [undefined];
        for (const targetId of targets) {
            const action: GameAction = {
                type: 'PLAY_CARD', playerId,
                payload: targetId ? { cardId: card.id, targetId } : { cardId: card.id },
            };
            if (legal(action)) return action;
        }
    }

    // 3. hero power
    const power = state.counters.hero_power[playerId];
    if (power && mana >= 2 && !state.counters.hero_power_used[playerId]) {
        const payload = power === 'fireblast' ? { targetId: `hero_${opponent(state, playerId)}` } : {};
        const action: GameAction = { type: 'USE_HERO_POWER', playerId, payload };
        if (legal(action)) return action;
    }

    // 4. attacks: minions into taunt first (else face), then the weaponed hero
    const enemy = opponent(state, playerId);
    const taunts = (state.fields.battlefield[enemy] || [])
        .filter(m => hearthstoneDsl.cards?.[m.entityId]?.taunt === true)
        .map(m => m.id);
    const defenderId = taunts[0] ?? `hero_${enemy}`;

    for (const m of state.fields.battlefield[playerId] || []) {
        if (!m.counters || m.counters.summoningSickness || m.counters.attacksThisTurn > 0) continue;
        if (calculateAttack(state, m) <= 0) continue;
        const action: GameAction = { type: 'DECLARE_ATTACK', playerId, payload: { attackerId: m.id, defenderId } };
        if (legal(action)) return action;
    }
    if (heroAttackPower(state, playerId) > 0 && (state.counters.hero_attacks_this_turn[playerId] ?? 0) === 0) {
        const action: GameAction = {
            type: 'DECLARE_ATTACK', playerId,
            payload: { attackerId: `hero_${playerId}`, defenderId },
        };
        if (legal(action)) return action;
    }

    // 5. nothing productive left
    const end: GameAction = { type: 'HEARTHSTONE_END_TURN', playerId };
    return legal(end) ? end : null;
};
