import { MtgCardDef } from '../../types.js';
import { grantedCastActive, registerModifier } from '../../utils.js';

export const blazing_rootwalla = {
            id: 'blazing_rootwalla', name: 'Blazing Rootwalla', types: ['creature'], manaCost: 'R',
            text: '{R}: This creature gets +2/+0 until end of turn. Activate only once each turn. Madness {0}',
            subtypes: ['Lizard'], power: 1, toughness: 1,
            madness: true,
            alternateCosts: {
                madness: {
                    name: 'Madness {0}', cost: { mana: '0' },
                    available: (state, card) => grantedCastActive(state, card)
                        && card.counters?.grantedCastMethod === 'madness'
                        ? true : 'Madness is only available from its discard window.',
                },
            },
            abilities: {
                pump: {
                    name: 'Blazing Rootwalla: +2/+0', manaCost: 'R', oncePerTurn: true,
                    resolveEffect: (state, instance, _c, _targets) =>
                        registerModifier(state, { key: 'blaze', sourceTemplateId: 'blazing_rootwalla', sourceInstanceId: instance.counters!.source as string, targetId: instance.counters!.source as string }),
                },
            },
            modifiers: {
                blaze: { calculatePower: (b) => b + 2, untilEndOfTurn: true },
            },
        } satisfies MtgCardDef;
