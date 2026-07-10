import { MtgCardDef } from '../../types.js';
import { grantedCastActive, registerModifier } from '../../utils.js';

export const basking_rootwalla = {
            id: 'basking_rootwalla', name: 'Basking Rootwalla', types: ['creature'], manaCost: 'G',
            text: '{1}{G}: This creature gets +2/+2 until end of turn. Activate only once each turn. Madness {0}',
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
                    name: 'Basking Rootwalla: +2/+2', manaCost: '1G', oncePerTurn: true,
                    resolveEffect: (state, instance, _c, _targets) =>
                        registerModifier(state, { key: 'bask', sourceTemplateId: 'basking_rootwalla', sourceInstanceId: instance.counters!.source as string, targetId: instance.counters!.source as string }),
                },
            },
            modifiers: {
                bask: { calculatePower: (b) => b + 2, calculateToughness: (b) => b + 2, untilEndOfTurn: true },
            },
        } satisfies MtgCardDef;
