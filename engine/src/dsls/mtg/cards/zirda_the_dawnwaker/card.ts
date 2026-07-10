import { findEntity } from '../../../../engine/index.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { registerModifier, targetCreature } from '../../utils.js';

export const zirda_the_dawnwaker = {
            id: 'zirda_the_dawnwaker', name: 'Zirda, the Dawnwaker', types: ['creature'], manaCost: '1(RW)(RW)',
            text: "Companion — Each permanent card in your starting deck has an activated ability. Abilities you activate that aren't mana abilities cost {2} less to activate. This effect can't reduce the mana in that cost to less than one mana. {1}, {T}: Target creature can't block this turn.",
            supertypes: ['Legendary'], subtypes: ['Elemental', 'Fox'], power: 3, toughness: 3,
            reduceAbilityCost: 2, abilityCostFloor: true,
            abilities: {
                rouse: {
                    name: "Zirda: target creature can't block this turn", manaCost: '1', tapCost: true,
                    validateTargets: targetCreature('a creature on the battlefield'),
                    resolveEffect: (state, _i, _c, targets) =>
                        targets[0] && findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, targets[0])
                            ? registerModifier(state, { key: 'drowsy', sourceTemplateId: 'zirda_the_dawnwaker', sourceInstanceId: targets[0], targetId: targets[0] })
                            : [],
                },
            },
            modifiers: {
                drowsy: { grantKeywords: ['cantBlock'], untilEndOfTurn: true },
            },
        } satisfies MtgCardDef;
