/** Bespoke hooks for peer_into_the_abyss (data half in card.json). Both
 *  halves round UP; life loss only when the total is positive (halving a
 *  nonpositive total is a no-op, not a gain). */
import { MtgCardDef } from '../../types.js';
import { modifyCounter } from '../../writes.js';

export const validateTargets: NonNullable<MtgCardDef['validateTargets']> = (state, targets) =>
    targets.length === 1 && state.players.includes(targets[0]!) ? true : 'Requires one target player.';

export const resolveEffect: NonNullable<MtgCardDef['resolveEffect']> = (state, _i, _c, targets) => {
    const who = targets[0];
    if (!who || !state.players.includes(who)) return [];
    const draws = Math.ceil((state.fields.deck[who] || []).length / 2);
    const life = state.counters.health[who] ?? 0;
    const loss = life > 0 ? Math.ceil(life / 2) : 0;
    return [
        ...(draws > 0 ? [{ type: 'DRAW_CARD', payload: { playerId: who, count: draws } }] : []),
        ...(loss > 0 ? [modifyCounter({ counterId: 'health', playerId: who, operation: 'add', value: -loss })] : []),
    ];
};
