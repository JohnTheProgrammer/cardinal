/** Bespoke hooks for unholy_annex_ritual_chamber (data half in card.json) —
 *  a Room (CR 720, Duskmourn), fully door-modeled: cast EITHER half (the
 *  default method is the Unholy Annex door; alternateCosts.chamber is the
 *  Ritual Chamber door), and unlock the other later as a sorcery for its
 *  cost. Door state lives in annexUnlocked/chamberUnlocked instance
 *  counters; each door's ability is gated on ITS door. "When you unlock
 *  this door" fires on BOTH unlock routes (entry with that door, or the
 *  later unlock ability). */
import { findEntity, getCardBehavior, modifyEntityCounter } from '@cardinal/engine/engine/index.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { chosenMethod, expireSourceNotOnBattlefield, gainLife, mintCreatureTokens } from '../../utils.js';
import { modifyCounter } from '../../writes.js';

export const triggers: NonNullable<MtgCardDef['triggers']> = {
    // Entry: unlock the door it was CAST as (counters.method survives the
    // stack → battlefield move). Chamber entry IS an unlock → the Demon.
    open_door: {
        on: 'PERMANENT_ENTERED',
        isExpired: expireSourceNotOnBattlefield,
        handle: (state, self, action, index) => {
            if (action.payload?.entityId !== self.id) return [];
            const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
            if (!controller) return [];
            if (chosenMethod(self as MtgCardInstance) === 'chamber') {
                return [
                    modifyEntityCounter({ entityId: self.id, counterKey: 'chamberUnlocked', operation: 'set', value: true }),
                    ...mintCreatureTokens(state, 'demon_token', controller, 1, { uniq: index }),
                ];
            }
            return [modifyEntityCounter({ entityId: self.id, counterKey: 'annexUnlocked', operation: 'set', value: true })];
        },
    },
    annex_tithe: {
        on: 'END_STEP_BEGAN',
        isExpired: expireSourceNotOnBattlefield,
        handle: (state, self, action, _index) => {
            // The Annex ability is live only while ITS door is unlocked.
            if ((self as MtgCardInstance).counters?.annexUnlocked !== true) return [];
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

export const abilities: NonNullable<MtgCardDef['abilities']> = {
    unlock_chamber: {
        name: 'Unlock Ritual Chamber ({3}{B}{B}): create a 6/6 flying Demon', manaCost: '3BB', sorceryOnly: true,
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
    unlock_annex: {
        name: 'Unlock Unholy Annex ({2}{B}): the end-step tithe', manaCost: '2B', sorceryOnly: true,
        activationCondition: (_state, source) =>
            source.counters?.annexUnlocked === true ? 'Unholy Annex is already unlocked.' : true,
        resolveEffect: (state, instance, _controllerId, _targets) => {
            const source = instance.counters!.source as string;
            const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, source);
            if (!loc || loc.fieldName !== 'battlefield') return [];
            return [modifyEntityCounter({ entityId: source, counterKey: 'annexUnlocked', operation: 'set', value: true })];
        },
    },
};
