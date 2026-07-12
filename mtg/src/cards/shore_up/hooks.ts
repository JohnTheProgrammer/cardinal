/** Bespoke hooks for shore_up — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { modifyEntityCounter } from '@cardinal/engine/engine/index.js';
import { MtgCardDef } from '../../types.js';
import { registerModifier } from '../../utils.js';

export const resolveEffect: NonNullable<MtgCardDef['resolveEffect']> = (state, instance, _controller, targets) => {
                const t = targets[0]!;
                return [
                    ...registerModifier(state, { key: 'shore_buff', sourceTemplateId: 'shore_up', sourceInstanceId: instance.id, targetId: t }),
                    modifyEntityCounter({ entityId: t, counterKey: 'tapped', operation: 'set', value: false }),
                ];
            };

export const modifiers: NonNullable<MtgCardDef['modifiers']> = {
                shore_buff: {
                    calculatePower: (base) => base + 1,
                    calculateToughness: (base) => base + 1,
                    grantKeywords: ['hexproof'],
                    untilEndOfTurn: true,
                },
            };
