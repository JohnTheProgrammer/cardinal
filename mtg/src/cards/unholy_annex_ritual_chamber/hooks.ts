/** Bespoke hooks for unholy_annex_ritual_chamber (data half in card.json) —
 *  a Room (CR 720, Duskmourn). MODEL: cast = the Unholy Annex door (its
 *  {2}{B} cost is the card's manaCost); the Ritual Chamber door is a
 *  sorcery-speed unlock ability for {3}{B}{B} that mints the Demon.
 *  DIVERGENCE: the Chamber half can't be cast FIRST — the deck's line
 *  (Annex early, unlock Chamber later) is the supported one. */
import { findEntity, getCardBehavior, modifyEntityCounter } from '@cardinal/engine/engine/index.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { expireSourceNotOnBattlefield, gainLife, mintCreatureTokens } from '../../utils.js';
import { modifyCounter } from '../../writes.js';

export const abilities: NonNullable<MtgCardDef['abilities']> = {
    unlock_chamber: {
        name: 'Unlock Ritual Chamber: create a 6/6 flying Demon', manaCost: '3BB', sorceryOnly: true,
        activationCondition: (_state, source) =>
            source.counters?.chamberUnlocked === true ? 'Ritual Chamber is already unlocked.' : true,
        resolveEffect: (state, instance, controllerId, _targets) => {
            const source = instance.counters!.source as string;
            const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, source);
            if (!loc || loc.fieldName !== 'battlefield') return [];
            if ((loc.entity as { counters?: Record<string, unknown> }).counters?.chamberUnlocked === true) return [];
            return [
                modifyEntityCounter({ entityId: source, counterKey: 'chamberUnlocked', operation: 'set', value: true }),
                ...mintCreatureTokens(state, 'demon_token', controllerId, 1, { uniq: instance.id }),
            ];
        },
    },
};

export const triggers: NonNullable<MtgCardDef['triggers']> = {
    annex_tithe: {
        on: 'END_STEP_BEGAN',
        isExpired: expireSourceNotOnBattlefield,
        handle: (state, self, action, _index) => {
            const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
            if (!controller || action.payload?.playerId !== controller) return [];
            const hasDemon = (state.fields.battlefield[controller] || []).some(c =>
                (getCardBehavior(getMtgDsl(), c).subtypes ?? []).includes('Demon'));
            const opponent = state.players.find(p => p !== controller);
            return [
                { type: 'DRAW_CARD', payload: { playerId: controller } },
                ...(hasDemon && opponent
                    ? [modifyCounter({ counterId: 'health', playerId: opponent, operation: 'add', value: -2 }),
                       ...gainLife(state, controller, 2)]
                    : [modifyCounter({ counterId: 'health', playerId: controller, operation: 'add', value: -2 })]),
            ];
        },
    },
};
