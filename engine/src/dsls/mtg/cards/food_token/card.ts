import { MtgCardDef } from '../../types.js';
import { gainLife } from '../../utils.js';

export const food_token = {
            id: 'food_token', name: 'Food', types: ['artifact'], isToken: true,
            text: '{2}, {T}, Sacrifice this token: You gain 3 life.', subtypes: ['Food'],
            abilities: {
                eat: {
                    name: 'Food: gain 3 life', manaCost: '2', tapCost: true, sacrificeSourceCost: true,
                    resolveEffect: (state, instance, _c, _targets) =>
                        gainLife(state, instance.counters!.controller as string, 3),
                },
            },
        } satisfies MtgCardDef;
