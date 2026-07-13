/** Bespoke hooks for zacama_primal_calamity (data half in card.json). The
 *  ETB untap is gated on "if you cast it" — the enteredFromStack provenance
 *  stamp (a reanimated/put Zacama unlocks nothing). */
import { findEntity, getCardBehavior, modifyEntityCounter } from '@cardinal/engine/engine/index.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { destroyPermanent, gainLife, isCreatureNow } from '../../utils.js';

export const triggers: NonNullable<MtgCardDef['triggers']> = {
    world_reawakening: {
        on: 'PERMANENT_ENTERED',
        handle: (state, self, action, _index) => {
            if (action.payload?.entityId !== self.id) return [];
            // "if you cast it": entry provenance is the STACK (a resolved
            // spell), not a graveyard/library/hand put.
            if (action.payload?.fromField !== 'stack') return [];
            const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
            if (!controller) return [];
            return (state.fields.battlefield[controller] || [])
                .filter(c => c.counters?.tapped === true && getCardBehavior(getMtgDsl(), c).types.includes('land'))
                .map(c => modifyEntityCounter({ entityId: c.id, counterKey: 'tapped', operation: 'set', value: false }));
        },
    },
};

export const abilities: NonNullable<MtgCardDef['abilities']> = {
    sear: {
        name: 'Zacama: deal 3 damage to target creature', manaCost: '2R',
        validateTargets: (state, targets) => {
            const loc = targets.length === 1 ? findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, targets[0]!) : null;
            return loc && loc.fieldName === 'battlefield' && isCreatureNow(state, loc.entity as MtgCardInstance)
                ? true : 'Requires one target creature.';
        },
        resolveEffect: (_state, instance, _c, targets) =>
            targets[0] ? [{ type: 'DAMAGE_TARGET', payload: { targetId: targets[0], amount: 3, sourceId: (instance.counters?.source as string | undefined) ?? instance.id } }] : [],
    },
    devour: {
        name: 'Zacama: destroy target artifact or enchantment', manaCost: '2G',
        validateTargets: (state, targets) => {
            const loc = targets.length === 1 ? findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, targets[0]!) : null;
            if (!loc || loc.fieldName !== 'battlefield') return 'Requires one target artifact or enchantment.';
            const b = getCardBehavior(getMtgDsl(), loc.entity as MtgCardInstance);
            return b.types.includes('artifact') || b.types.includes('enchantment')
                ? true : `'${(loc.entity as MtgCardInstance).name}' is not an artifact or enchantment.`;
        },
        resolveEffect: (state, _instance, _c, targets) =>
            targets[0] ? destroyPermanent(state, targets[0]) : [],
    },
    bask: {
        name: 'Zacama: gain 3 life', manaCost: '2W',
        resolveEffect: (state, instance, _c, _targets) => {
            const source = instance.counters!.source as string;
            const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, source)?.playerId
                ?? (instance.counters?.controller as string | undefined);
            return controller ? gainLife(state, controller, 3) : [];
        },
    },
};
