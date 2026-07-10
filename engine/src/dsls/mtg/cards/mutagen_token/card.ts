import { modifyEntityCounter } from '../../../../engine/index.js';
import { MtgCardDef } from '../../types.js';
import { targetCreature } from '../../utils.js';

/** Michelangelo's token: a Mutagen artifact — {1},{T},Sac: +1/+1 on a
         *  target creature (sorcery-speed). Michelangelo's replacement makes that
         *  land as +2/+2 on your own creatures. */
export const mutagen_token = {
            id: 'mutagen_token', name: 'Mutagen', types: ['artifact'], isToken: true,
            text: '{1}, {T}, Sacrifice this token: Put a +1/+1 counter on target creature. Activate only as a sorcery.',
            abilities: {
                infuse: {
                    name: 'Mutagen: put a +1/+1 counter on target creature',
                    manaCost: '1', tapCost: true, sacrificeSourceCost: true, sorceryOnly: true,
                    validateTargets: targetCreature('a creature on the battlefield'),
                    resolveEffect: (_state, _instance, _c, targets) =>
                        [modifyEntityCounter({ entityId: targets[0]!, counterKey: 'plus1', operation: 'add', value: 1 })],
                },
            },
        } satisfies MtgCardDef;
