/** Bespoke hooks for mother_of_runes — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { MtgCardDef, choiceTemplateId } from '../../types.js';
import { postChoice, targetCreature } from '../../utils.js';

export const abilities: NonNullable<MtgCardDef['abilities']> = {
                shield: {
                    name: 'Mother of Runes: protection until end of turn', tapCost: true,
                    validateTargets: targetCreature('a creature you control', { controller: 'self' }),
                    resolveEffect: (state, instance, controllerId, targets) =>
                        postChoice(state, choiceTemplateId('giver_of_runes', 'hue'), controllerId, { ward: targets[0]!, allowColorless: false }, instance.id),
                },
            };
