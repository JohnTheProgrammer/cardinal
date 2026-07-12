/** Bespoke hooks for mutavault (data half in card.json) — the
 *  creeping_tar_pit creature-land animation shape. DIVERGENCE from print:
 *  "all creature types" is modeled as the single subtype Shapeshifter (no
 *  changeling machinery yet); card.json text states the implemented behavior. */
import { findEntity } from '@cardinal/engine/engine/index.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { registerModifier } from '../../utils.js';

export const abilities: NonNullable<MtgCardDef['abilities']> = {
    animate: {
        name: 'Mutavault: become a 2/2 Shapeshifter until end of turn', manaCost: '1',
        resolveEffect: (state, instance, _c, _targets) => {
            const source = instance.counters!.source as string;
            return findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, source)?.fieldName === 'battlefield'
                ? registerModifier(state, { key: 'vault', sourceTemplateId: 'mutavault', sourceInstanceId: source, targetId: source })
                : [];
        },
    },
};

export const modifiers: NonNullable<MtgCardDef['modifiers']> = {
    vault: {
        untilEndOfTurn: true, layer: '7b',
        modifyTypes: (types) => types.includes('creature') ? types : [...types, 'creature'],
        modifySubtypes: (subtypes) => [...subtypes, 'Shapeshifter'],
        calculatePower: () => 2,
        calculateToughness: () => 2,
    },
};
