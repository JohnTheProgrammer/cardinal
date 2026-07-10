import { findEntity } from '../../../../engine/index.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { gainLife, targetCreature } from '../../utils.js';
import { moveEntity } from '../../writes.js';

export const oust = {
            id: 'oust', name: 'Oust', types: ['sorcery'], manaCost: 'W',
            text: 'Put target creature into its owner\'s library second from the top. Its controller gains 3 life.',
            validateTargets: targetCreature('a creature on the battlefield'),
            resolveEffect: (state, _i, _c, targets) => {
                const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, targets[0]!);
                if (!loc || loc.fieldName !== 'battlefield') return [];
                const perm = loc.entity as MtgCardInstance;
                const owner = (perm.owner as string | undefined) ?? loc.playerId!;
                return [
                    moveEntity({ entityId: perm.id, toField: 'deck', toPlayerId: owner, index: 1 }),
                    ...gainLife(state, loc.playerId!, 3),
                ];
            },
        } satisfies MtgCardDef;
