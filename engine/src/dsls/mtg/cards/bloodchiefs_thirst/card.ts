import { findEntity, getCardBehavior } from '../../../../engine/index.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { chosenOptions, destroyPermanent, manaValue, targetCreatureOrPlaneswalker } from '../../utils.js';

export const bloodchiefs_thirst = {
            id: 'bloodchiefs_thirst', name: "Bloodchief's Thirst", types: ['sorcery'], manaCost: 'B',
            text: 'Kicker {2}{B}. Destroy target creature or planeswalker with mana value 2 or less. If this spell was kicked, instead destroy target creature or planeswalker.',
            optionalCosts: { options: { kicked: { cost: '2B', name: 'Kicker {2}{B}' } } },
            validateTargets: targetCreatureOrPlaneswalker,
            resolveEffect: (state, instance, _c, targets) => {
                const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, targets[0]!);
                if (!loc || loc.fieldName !== 'battlefield') return [];
                const kicked = chosenOptions(instance).includes('kicked');
                const mv = manaValue(getCardBehavior(getMtgDsl(), loc.entity as MtgCardInstance));
                return kicked || mv <= 2 ? destroyPermanent(state, targets[0]!) : [];
            },
        } satisfies MtgCardDef;
