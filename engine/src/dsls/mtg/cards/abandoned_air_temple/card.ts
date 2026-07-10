import { getCardBehavior, modifyEntityCounter } from '../../../../engine/index.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef } from '../../types.js';

export const abandoned_air_temple = {
            id: 'abandoned_air_temple', name: 'Abandoned Air Temple', types: ['land'],
            text: 'This land enters tapped unless you control a basic land. {T}: Add {W}. {3}{W}, {T}: Put a +1/+1 counter on each creature you control.',
            entersTappedIf: (state, controllerId) =>
                !(state.fields.battlefield[controllerId] || []).some(c =>
                    (getCardBehavior(getMtgDsl(), c).supertypes ?? []).includes('Basic')),
            manaAbilities: { w: { produces: 'W' } },
            abilities: {
                inspire: {
                    name: 'Abandoned Air Temple: +1/+1 counter on each of your creatures',
                    manaCost: '3W', tapCost: true,
                    resolveEffect: (state, instance, _c, _targets) => {
                        const controller = instance.counters!.controller as string;
                        return (state.fields.battlefield[controller] || [])
                            .filter(c => getCardBehavior(getMtgDsl(), c).types.includes('creature'))
                            .map(c => modifyEntityCounter({ entityId: c.id, counterKey: 'plus1', operation: 'add', value: 1 }));
                    },
                },
            },
        } satisfies MtgCardDef;
