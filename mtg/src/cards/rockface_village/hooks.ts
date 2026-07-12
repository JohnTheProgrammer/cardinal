/** Bespoke hooks for rockface_village — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { MtgCardDef } from '../../types.js';
import { registerModifier, targetCreature } from '../../utils.js';

export const abilities: NonNullable<MtgCardDef['abilities']> = {
                rally: {
                    name: 'Rockface Village: +1/+0 and haste',
                    manaCost: 'R', tapCost: true, sorceryOnly: true,
                    validateTargets: targetCreature('a Lizard, Mouse, Otter, or Raccoon you control',
                        { controller: 'self', subtypes: ['Lizard', 'Mouse', 'Otter', 'Raccoon'] }),
                    resolveEffect: (state, _instance, _controller, targets) =>
                        registerModifier(state, { key: 'village_pump', sourceTemplateId: 'rockface_village', sourceInstanceId: targets[0]!, targetId: targets[0]! }),
                },
            };

export const modifiers: NonNullable<MtgCardDef['modifiers']> = {
                village_pump: { calculatePower: (base) => base + 1, grantKeywords: ['haste'], untilEndOfTurn: true },
            };
