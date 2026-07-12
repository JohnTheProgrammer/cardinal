/** Bespoke hooks for sylvan_safekeeper — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { MtgCardDef } from '../../types.js';
import { registerModifier, targetCreature } from '../../utils.js';

export const abilities: NonNullable<MtgCardDef['abilities']> = {
                protect: {
                    name: 'Sylvan Safekeeper: target creature you control gains shroud',
                    costComponents: { sacrifice: { type: 'land', count: 1 } },
                    validateTargets: targetCreature('a creature you control', { controller: 'self' }),
                    resolveEffect: (state, instance, _c, targets) =>
                        registerModifier(state, { key: 'safekeep', sourceTemplateId: 'sylvan_safekeeper', sourceInstanceId: instance.id, targetId: targets[0]! }),
                },
            };
