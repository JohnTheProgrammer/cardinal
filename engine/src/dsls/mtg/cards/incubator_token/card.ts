import { MtgCardDef } from '../../types.js';
import { transformTo } from '../../utils.js';

export const incubator_token = {
            id: 'incubator_token', name: 'Incubator', types: ['artifact'], isToken: true,
            text: '{2}: Transform this token.', subtypes: ['Incubator'],
            backFace: 'phyrexian_token',
            abilities: {
                hatch: {
                    name: 'Incubator: transform', manaCost: '2',
                    resolveEffect: (state, instance, _c, _t) =>
                        transformTo(state, instance.counters!.source as string, 'phyrexian_token'),
                },
            },
        } satisfies MtgCardDef;
