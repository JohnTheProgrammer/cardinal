import { findEntity } from '../../../../engine/index.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { targetCreature } from '../../utils.js';
import { moveEntity } from '../../writes.js';

/**
         * Unsummon — "Return target creature to its owner's hand." The first
         * consumer of instance ownership: the card goes to its OWNER's hand
         * (CR 108.3), not its controller's. A bounced token reaches the hand
         * and immediately ceases via the token SBA (CR 111.7).
         */
export const unsummon = {
            id: 'unsummon', name: 'Unsummon', types: ['instant'], manaCost: 'U',
            text: 'Return target creature to its owner\'s hand.',
            validateTargets: targetCreature('a creature on the battlefield'),
            resolveEffect: (state, _instance, _controller, targets) => {
                const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, targets[0]!)!;
                const owner = (loc.entity as MtgCardInstance).owner ?? loc.playerId!;
                return [moveEntity({ entityId: targets[0]!, toField: 'hand', toPlayerId: owner })];
            },
        } satisfies MtgCardDef;
