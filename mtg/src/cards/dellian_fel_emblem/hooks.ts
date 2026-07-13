/** Bespoke hooks for dellian_fel_emblem — listens on the LIFE_GAINED
 *  semantic event (the gainLife chokepoint's marker). "Target opponent" is
 *  the lone opponent in the two-player pool, per the standing 2p convention
 *  (battles' protector, jace_emblem's mill target). */
import { MtgCardDef, MtgCardInstance } from '../../types.js';
import { modifyCounter } from '../../writes.js';

export const triggers: NonNullable<MtgCardDef['triggers']> = {
    drain: {
        on: 'LIFE_GAINED',
        handle: (state, self, action) => {
            const owner = (self as MtgCardInstance).owner as string | undefined;
            if (!owner || action.payload?.playerId !== owner) return [];
            const amount = (action.payload?.amount as number | undefined) ?? 0;
            const opponent = state.players.find(p => p !== owner);
            return amount > 0 && opponent
                ? [modifyCounter({ counterId: 'health', playerId: opponent, operation: 'add', value: -amount })]
                : [];
        },
    },
};
