import { modifyEntityCounter } from '../../../../engine/index.js';
import { MtgCardDef } from '../../types.js';
import { registerModifier, targetCreature } from '../../utils.js';

/**
         * Shore Up — "Target creature you control gets +1/+1 and gains
         * hexproof until end of turn. Untap it." The hexproof client: granted
         * via `grantKeywords` on a UEOT modifier, enforced by the generic
         * targeting restriction at cast, activation, AND fizzle re-validation
         * — so casting it in response to opponent removal saves the creature
         * by the ordinary fizzle rule.
         */
export const shore_up = {
            id: 'shore_up', name: 'Shore Up', types: ['instant'], manaCost: 'U',
            text: 'Target creature you control gets +1/+1 and gains hexproof until end of turn. Untap it.',
            validateTargets: targetCreature('a creature you control', { controller: 'self' }),
            resolveEffect: (state, instance, _controller, targets) => {
                const t = targets[0]!;
                return [
                    ...registerModifier(state, { key: 'shore_buff', sourceTemplateId: 'shore_up', sourceInstanceId: instance.id, targetId: t }),
                    modifyEntityCounter({ entityId: t, counterKey: 'tapped', operation: 'set', value: false }),
                ];
            },
            modifiers: {
                shore_buff: {
                    calculatePower: (base) => base + 1,
                    calculateToughness: (base) => base + 1,
                    grantKeywords: ['hexproof'],
                    untilEndOfTurn: true,
                },
            },
        } satisfies MtgCardDef;
