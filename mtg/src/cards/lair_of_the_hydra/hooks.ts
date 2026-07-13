/** Bespoke hooks for lair_of_the_hydra (data half in card.json) — the
 *  animationLand shape with an X-sized body: the activation stamps hydra_x
 *  on the land (the unlicensed_hearse provenance-counter idiom) and the
 *  until-EOT modifier reads it. */
import { findEntity, getCardBehavior, modifyEntityCounter } from '@cardinal/engine/engine/index.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { registerModifier } from '../../utils.js';

export const entersTappedIf: NonNullable<MtgCardDef['entersTappedIf']> = (state, controllerId) =>
    (state.fields.battlefield[controllerId] || []).filter(c =>
        getCardBehavior(getMtgDsl(), c).types.includes('land')).length >= 2;

export const abilities: NonNullable<MtgCardDef['abilities']> = {
    animate: {
        name: 'Lair of the Hydra: become an X/X Hydra until end of turn', manaCost: 'XG',
        activationCondition: (_state, _source, _pid) => true,
        resolveEffect: (state, instance, _c, _targets) => {
            const source = instance.counters!.source as string;
            const x = (instance.counters?.x as number | undefined) ?? 0;
            if (x <= 0) return []; // "X can't be 0"
            return findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, source)?.fieldName === 'battlefield'
                ? [
                    modifyEntityCounter({ entityId: source, counterKey: 'hydra_x', operation: 'set', value: x }),
                    ...registerModifier(state, { key: 'animate_land', sourceTemplateId: 'lair_of_the_hydra', sourceInstanceId: source, targetId: source }),
                ]
                : [];
        },
    },
};

export const modifiers: NonNullable<MtgCardDef['modifiers']> = {
    animate_land: {
        untilEndOfTurn: true, layer: '7b',
        modifyTypes: (types) => types.includes('creature') ? types : [...types, 'creature'],
        modifySubtypes: (subtypes) => [...subtypes, 'Hydra'],
        calculatePower: (_b, _state, target) => (target.counters?.hydra_x as number | undefined) ?? 0,
        calculateToughness: (_b, _state, target) => (target.counters?.hydra_x as number | undefined) ?? 0,
    },
};
