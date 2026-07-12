/** Bespoke hooks for dismember — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { MtgCardDef } from '../../types.js';
import { registerModifier } from '../../utils.js';

export const resolveEffect: NonNullable<MtgCardDef['resolveEffect']> = (state, instance, _c, targets) =>
                registerModifier(state, { key: 'shrink', sourceTemplateId: 'dismember', sourceInstanceId: instance.id, targetId: targets[0]! });

export const modifiers: NonNullable<MtgCardDef['modifiers']> = {
                shrink: {
                    calculatePower: (base) => base - 5,
                    calculateToughness: (base) => base - 5,
                    untilEndOfTurn: true,
                },
            };
