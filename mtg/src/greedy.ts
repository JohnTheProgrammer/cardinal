// ─── Stepwise greedy MTG policy (a session BotDriver) ────────────────────────
// The golden simulation's driver policy (mtg-golden.test.ts), exposed one
// action at a time for a match host: answer own choices by fixed policy, play
// a land, tap out, cast whatever sticks, attack with everything, chump-block,
// otherwise pass priority. Candidates are dry-run validated except choice
// answers — a rejected choice answer would deadlock the match, so it is
// returned unchecked and the host's drain throws loudly on a policy bug.

import { dispatch, getCardBehavior } from '@cardinal/engine/engine/index.js';
import type { GameAction, GameState } from '@cardinal/engine/engine/types.js';
import type { BotDriver } from '@cardinal/engine/session/types.js';
import {
    mtgDsl, hasKeyword, calculatePower, calculateToughness, planAndPay,
    type MtgCounters, type MtgFields, type MtgCardDef, type MtgEntityDef, type MtgCardInstance,
} from './index.js';

type MState = GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>;

function answerFor(state: MState, choice: MtgCardInstance, playerId: string): Record<string, unknown> | null {
    const tid = choice.entityId;
    const counters = (choice.counters ?? {}) as Record<string, unknown>;
    const opp = state.players.find(p => p !== playerId)!;
    if (tid === 'mulligan') return { choiceId: choice.id, answer: { keep: true, bottom: [] } };
    if (tid === 'cleanup_discard') {
        const excess = (counters.excess as number) ?? 1;
        return { answer: { discard: (state.fields.hand[playerId] || []).slice(0, excess).map(c => c.id) } };
    }
    if (tid === 'pay_or_counter') {
        // "Counter unless its controller pays N" (Spell Stutter, Mana Leak & co.,
        // all now the shared pay_or_counter choice). Pay the ransom to save the
        // spell when we can actually afford it, else let it be countered.
        const cost = String(counters.amount ?? 0);
        return { answer: { pay: planAndPay(state, playerId, cost) !== null } };
    }
    if (tid === 'opt_scry') return { answer: { toBottom: false } };
    if (tid === 'sleight_of_hand_pick') return { answer: { toHand: counters.first } };
    if (tid === 'three_steps_ahead_discard') {
        const first = (state.fields.hand[playerId] || [])[0];
        return first ? { answer: { discard: [first.id] } } : null;
    }
    if (tid === 'screaming_nemesis_reflect') return { answer: { target: opp } };
    if (tid === 'order_triggers') {
        let count = 0;
        try {
            count = (JSON.parse((counters.groups as string) ?? '[]') as unknown[]).length;
        } catch { /* leave 0 */ }
        return { answer: { order: Array.from({ length: count }, (_, i) => i) } };
    }
    if (tid === 'manifold_mouse_combat_mode') {
        const mouse = (state.fields.battlefield[playerId] || []).find(c =>
            (getCardBehavior(mtgDsl, c).subtypes ?? []).includes('Mouse'));
        return mouse ? { answer: { mode: 'doubleStrike', target: mouse.id } } : null;
    }
    if (tid === 'declare_attackers') {
        // Attack with everything that legally can (into the opponent's face —
        // greedy never targets planeswalkers).
        const attackerIds = (state.fields.battlefield[playerId] || []).filter(c =>
            getCardBehavior(mtgDsl, c).types.includes('creature') && !c.counters?.tapped
            && (!c.counters?.summoningSickness || hasKeyword(state, c, 'haste'))).map(c => c.id);
        return { answer: { attackerIds } };
    }
    if (tid === 'declare_blockers') {
        // One chump block: the first eligible untapped creature onto the first
        // attacker (respecting flying), else declare no blocks.
        const active = state.turnState.activePlayerId!;
        const attacker = (state.fields.battlefield[active] || []).find(c => c.counters?.attacking);
        const blocker = attacker && (state.fields.battlefield[playerId] || []).find(c =>
            getCardBehavior(mtgDsl, c).types.includes('creature') && !c.counters?.tapped
            && (!hasKeyword(state, attacker, 'flying') || hasKeyword(state, c, 'flying')));
        return { answer: { blocks: (attacker && blocker) ? [{ blockerId: blocker.id, attackerId: attacker.id }] : [] } };
    }
    if (tid === 'assign_combat_damage') {
        const step = ((counters.step as 'first' | 'regular') ?? 'regular');
        const active = state.turnState.activePlayerId!;
        const defender = state.players.find(p => p !== active)!;
        const dBoard = state.fields.battlefield[defender] || [];
        const assignments: Record<string, Record<string, number>> = {};
        for (const attacker of state.fields.battlefield[active] || []) {
            if (!attacker.counters?.attacking) continue;
            const blockers = dBoard.filter(b => b.counters?.blocking === attacker.id);
            const trample = hasKeyword(state, attacker, 'trample');
            if (!(blockers.length >= 2 || (blockers.length >= 1 && trample))) continue;
            const fs = hasKeyword(state, attacker, 'firstStrike');
            const ds = hasKeyword(state, attacker, 'doubleStrike');
            if (!(step === 'first' ? (fs || ds) : (!fs || ds))) continue;
            let remaining = calculatePower(state, attacker);
            const division: Record<string, number> = {};
            for (const b of blockers) {
                const lethal = Math.max(0, calculateToughness(state, b) - ((b.counters?.damage as number) ?? 0));
                const give = Math.min(remaining, lethal);
                division[b.id] = give;
                remaining -= give;
            }
            if (remaining > 0) {
                if (trample) division[defender] = remaining;
                else division[blockers[blockers.length - 1]!.id] = (division[blockers[blockers.length - 1]!.id] ?? 0) + remaining;
            }
            assignments[attacker.id] = division;
        }
        return { answer: { assignments } };
    }
    return null; // unknown template: leave it to a human / fail loudly upstream
}

/** Deadlock-proofing for any choice `answerFor` doesn't explicitly handle: run
 *  the choice template's own enumerateAnswers (every MTG choice def has one —
 *  authored, or the generic candidate-soup attached in index.ts) through its
 *  validateAnswer and return the first answer that passes. Null only if the
 *  template is unknown or genuinely offers no legal answer (a totality-law bug
 *  the engine tests would surface separately). */
function firstLegalAnswer(state: MState, choice: MtgCardInstance, playerId: string): unknown | null {
    const def = mtgDsl.cards?.[choice.entityId];
    if (!def?.enumerateAnswers) return null;
    for (const answer of def.enumerateAnswers(state, choice, playerId)) {
        if (!def.validateAnswer || def.validateAnswer(state, choice, answer, playerId) === true) return answer;
    }
    return null;
}

/** Cast-time payload policy for the golden pools (null = don't cast this). */
function castPayload(state: MState, playerId: string, card: MtgCardInstance): Record<string, unknown> | null {
    const opp = state.players.find(p => p !== playerId)!;
    const enemyCreature = (state.fields.battlefield[opp] || []).find(c => getCardBehavior(mtgDsl, c).types.includes('creature'));
    const ownCreature = (state.fields.battlefield[playerId] || []).find(c => getCardBehavior(mtgDsl, c).types.includes('creature'));
    switch (card.entityId) {
        case 'shock': case 'lightning_strike': case 'burst_lightning':
            return { targets: [opp] };
        case 'obliterating_bolt': case 'witchstalker_frenzy': case 'unsummon':
            return enemyCreature ? { targets: [enemyCreature.id] } : null;
        case 'monstrous_rage': case 'shore_up':
            return ownCreature ? { targets: [ownCreature.id] } : null;
        case 'faebloom_trick': return { targets: [] };
        case 'phantom_interference': return { targets: [], options: ['spirit'] };
        case 'three_steps_ahead': return { targets: [], options: ['draw'] };
        case 'spell_stutter': return null; // needs a stack target; too situational for greedy
        default: return {};
    }
}

export const greedyMtgBot: BotDriver<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef> = (state, playerId) => {
    if (state.counters.game_over) return null;
    const attempt = (action: GameAction): GameAction | null =>
        dispatch(mtgDsl, state, action).error === undefined ? action : null;

    // 1. the head pending choice, when it's ours (MTG choices are FIFO)
    const head = state.fields.pending_choices[0];
    if (head) {
        if ((head.counters as Record<string, unknown> | undefined)?.chooser !== playerId) return null;
        const payload = answerFor(state, head as MtgCardInstance, playerId);
        // answerFor's known-template answers are returned UNCHECKED on purpose:
        // an illegal one is a policy bug and the host throws (louder than a hang).
        if (payload) return { type: 'SUBMIT_CHOICE', playerId, payload };
        // SAFETY NET: a choice with no hardcoded policy (a renamed/shared/new
        // template) must NOT deadlock the match. Fall back to the DSL's own
        // enumerateAnswers + validateAnswer — the same machinery the client uses
        // — and take the first LEGAL answer. Degrades to a valid (if unclever)
        // move instead of a hang; a good policy for the template can be added to
        // answerFor later to play it better.
        const fallback = firstLegalAnswer(state, head as MtgCardInstance, playerId);
        return fallback !== null
            ? { type: 'SUBMIT_CHOICE', playerId, payload: { choiceId: head.id, answer: fallback } }
            : null;
    }

    if (state.counters.priority !== playerId) return null;
    const own = state.turnState.activePlayerId === playerId;
    const phase = state.turnState.phaseId;

    // 2. sorcery-speed development on own main phases
    if (own && (phase === 'main1' || phase === 'main2') && (state.fields.stack || []).length === 0) {
        const hand = state.fields.hand[playerId] || [];
        if ((state.counters.lands_played_this_turn[playerId] ?? 0) === 0) {
            const land = hand.find(c => getCardBehavior(mtgDsl, c).types.includes('land'));
            if (land) {
                const a = attempt({ type: 'PLAY_LAND', playerId, payload: { cardId: land.id } });
                if (a) return a;
            }
        }
        const untapped = (state.fields.battlefield[playerId] || []).find(c => {
            const b = getCardBehavior(mtgDsl, c);
            return (b.producesMana || b.manaAbilities) && !c.counters?.tapped;
        });
        if (untapped) {
            const extra = untapped.entityId === 'rockface_village' ? { abilityKey: 'colorless' } : {};
            const a = attempt({ type: 'ACTIVATE_MANA_ABILITY', playerId, payload: { cardId: untapped.id, ...extra } });
            if (a) return a;
        }
        for (const card of hand) {
            if (!getCardBehavior(mtgDsl, card).validateCast) continue;
            const payload = castPayload(state, playerId, card);
            if (payload === null) continue;
            const a = attempt({ type: 'CAST_SPELL', playerId, payload: { cardId: card.id, ...payload } });
            if (a) return a;
        }
    }

    // Declaring attackers/blockers is a turn-based action posted as a pending
    // choice at each step's onEnter (handled at step 1 above), NOT a priority
    // action — so nothing to do here.

    // 3. pass
    return attempt({ type: 'EXCHANGE_PRIORITY', playerId });
};
