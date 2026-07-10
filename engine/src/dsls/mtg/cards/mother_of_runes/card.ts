import { MtgCardDef, choiceTemplateId } from '../../types.js';
import { postChoice, targetCreature } from '../../utils.js';

export const mother_of_runes = {
            id: 'mother_of_runes', name: 'Mother of Runes', types: ['creature'], manaCost: 'W',
            text: '{T}: Target creature you control gains protection from the color of your choice until end of turn.',
            subtypes: ['Human', 'Cleric'], power: 1, toughness: 1,
            abilities: {
                shield: {
                    name: 'Mother of Runes: protection until end of turn', tapCost: true,
                    validateTargets: targetCreature('a creature you control', { controller: 'self' }),
                    resolveEffect: (state, instance, controllerId, targets) =>
                        postChoice(state, choiceTemplateId('giver_of_runes', 'hue'), controllerId, { ward: targets[0]!, allowColorless: false }, instance.id),
                },
            },
        } satisfies MtgCardDef;
