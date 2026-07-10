import { MtgCardDef } from '../../types.js';
import { registerModifier, targetCreature } from '../../utils.js';

/**
         * Rockface Village — Land with THREE abilities: "{T}: Add {C}" (a
         * colorless pool char, payable toward generic only — payMana's exact
         * colored matching gives that for free), "{T}: Add {R}. Spend this
         * mana only to cast a creature spell" (the restricted pool), and
         * "{R},{T}: target Lizard/Mouse/Otter/Raccoon you control gets +1/+0
         * and gains haste until end of turn. Activate only as a sorcery."
         */
export const rockface_village = {
            id: 'rockface_village', name: 'Rockface Village', types: ['land'],
            text: '{T}: Add {C}. {T}: Add {R}. Spend this mana only to cast creature spells. {R}, {T}: Target Lizard, Mouse, Otter, or Raccoon you control gets +1/+0 and gains haste until end of turn. Activate only as a sorcery.',
            manaAbilities: {
                colorless: { produces: 'C' },
                creature_red: { produces: 'R', restriction: 'creature' },
            },
            abilities: {
                rally: {
                    name: 'Rockface Village: +1/+0 and haste',
                    manaCost: 'R', tapCost: true, sorceryOnly: true,
                    validateTargets: targetCreature('a Lizard, Mouse, Otter, or Raccoon you control',
                        { controller: 'self', subtypes: ['Lizard', 'Mouse', 'Otter', 'Raccoon'] }),
                    resolveEffect: (state, _instance, _controller, targets) =>
                        registerModifier(state, { key: 'village_pump', sourceTemplateId: 'rockface_village', sourceInstanceId: targets[0]!, targetId: targets[0]! }),
                },
            },
            modifiers: {
                village_pump: { calculatePower: (base) => base + 1, grantKeywords: ['haste'], untilEndOfTurn: true },
            },
        } satisfies MtgCardDef;
