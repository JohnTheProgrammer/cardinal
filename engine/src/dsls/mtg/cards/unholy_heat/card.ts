import { getCardBehavior } from '../../../../engine/index.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef } from '../../types.js';
import { targetCreatureOrPlaneswalker } from '../../utils.js';

export const unholy_heat = {
            id: 'unholy_heat', name: 'Unholy Heat', types: ['instant'], manaCost: 'R',
            text: 'Unholy Heat deals 2 damage to target creature or planeswalker. Delirium — Unholy Heat deals 6 damage instead if there are four or more card types among cards in your graveyard.',
            validateTargets: targetCreatureOrPlaneswalker,
            resolveEffect: (state, instance, controllerId, targets) => {
                const cardTypesInYard = new Set((state.fields.graveyard[controllerId] || [])
                    .flatMap(c => getCardBehavior(getMtgDsl(), c).types));
                const amount = cardTypesInYard.size >= 4 ? 6 : 2;
                return [{ type: 'DAMAGE_TARGET', payload: { targetId: targets[0]!, amount, sourceId: instance.id } }];
            },
        } satisfies MtgCardDef;
