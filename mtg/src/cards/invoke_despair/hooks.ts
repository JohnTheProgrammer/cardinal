/** Bespoke hooks for invoke_despair (data half in card.json): three
 *  forceSacrifice arms in sequence — the pick choices queue serially — with
 *  the lose-2-and-caster-draws fallback fired at RESOLUTION time for each
 *  empty category ("if they can't" is checked when the arm happens, and an
 *  empty battlefield category is decidable up front). */
import { getCardBehavior } from '@cardinal/engine/engine/index.js';
import { GameAction } from '@cardinal/engine/engine/types.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCardInstance } from '../../types.js';
import { forceSacrifice } from '../../utils.js';
import { modifyCounter } from '../../writes.js';

const ARMS: Array<{ mode: string; type: string }> = [
    { mode: 'nontoken_or_token', type: 'creature' },
    { mode: 'enchantment', type: 'enchantment' },
    { mode: 'planeswalker', type: 'planeswalker' },
];

export const validateTargets: NonNullable<MtgCardDef['validateTargets']> = (state, targets, casterId) =>
    targets.length === 1 && state.players.includes(targets[0]!) && targets[0] !== casterId
        ? true : 'Requires one target opponent.';

export const resolveEffect: NonNullable<MtgCardDef['resolveEffect']> = (state, instance, controllerId, targets) => {
    const victim = targets[0];
    if (!victim || !state.players.includes(victim)) return [];
    const actions: GameAction[] = [];
    let missed = 0;
    for (const arm of ARMS) {
        const qualifies = (s: typeof state, c: MtgCardInstance) =>
            getCardBehavior(getMtgDsl(), c).types.includes(arm.type);
        const sac = forceSacrifice(state, victim, { causer: controllerId, mode: arm.mode, qualifies, uniq: `${instance.id}_${arm.type}` });
        if (sac.length > 0) actions.push(...sac);
        else missed += 1;
    }
    if (missed > 0) {
        actions.push(
            // One batched loss/draw pair for all empty categories — a single
            // count-carrying action, not repeated identical actions (THE
            // SIMULTANEITY LAW §4.1a).
            modifyCounter({ counterId: 'health', playerId: victim, operation: 'add', value: -2 * missed }),
            { type: 'DRAW_CARD', payload: { playerId: controllerId, count: missed } },
        );
    }
    return actions;
};
