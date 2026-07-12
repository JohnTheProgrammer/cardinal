/** Bespoke hooks for magebane_lizard (data half in card.json).
 *  Why hooks: a SPELL_CAST trigger whose amount reads the per-player cast
 *  counters (noncreature = spells_cast − creature_spells_cast, both already
 *  bumped by CAST_SPELL before triggers collect — so "this turn" includes
 *  the triggering spell, as the oracle text counts it). */
import { findEntity, getCardBehavior } from '@cardinal/engine/engine/index.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { expireSourceNotOnBattlefield } from '../../utils.js';

export const triggers: NonNullable<MtgCardDef['triggers']> = {
    scald: {
        on: 'SPELL_CAST',
        isExpired: expireSourceNotOnBattlefield,
        handle: (state, self, action, _index) => {
            const caster = action.playerId as string | undefined;
            const castId = action.payload?.cardId as string | undefined;
            if (!caster || !castId) return [];
            const cast = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, castId);
            if (!cast || getCardBehavior(getMtgDsl(), cast.entity as MtgCardInstance).types.includes('creature')) return [];
            const total = (state.counters.spells_cast_this_turn as Record<string, number>)[caster] ?? 0;
            const creatures = (state.counters.creature_spells_cast_this_turn as Record<string, number>)[caster] ?? 0;
            const amount = total - creatures;
            if (amount <= 0) return [];
            return [{ type: 'DAMAGE_TARGET', payload: { targetId: caster, amount, sourceId: self.id } }];
        },
    },
};
