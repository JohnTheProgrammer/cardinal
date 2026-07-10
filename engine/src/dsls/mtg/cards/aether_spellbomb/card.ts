import { findEntity } from '../../../../engine/index.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { targetCreature } from '../../utils.js';
import { moveEntity } from '../../writes.js';

export const aether_spellbomb = {
            id: 'aether_spellbomb', name: 'Aether Spellbomb', types: ['artifact'], manaCost: '1',
            text: '{U}, Sacrifice this artifact: Return target creature to its owner\'s hand. {1}, Sacrifice this artifact: Draw a card.',
            abilities: {
                bounce: {
                    name: 'Aether Spellbomb: return target creature to its owner\'s hand',
                    manaCost: 'U', sacrificeSourceCost: true,
                    validateTargets: targetCreature('a creature'),
                    resolveEffect: (state, _i, _c, targets) => {
                        const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, targets[0]!);
                        if (!loc || loc.fieldName !== 'battlefield') return [];
                        const perm = loc.entity as MtgCardInstance;
                        return [moveEntity({ entityId: perm.id, toField: 'hand', toPlayerId: (perm.owner as string | undefined) ?? loc.playerId! })];
                    },
                },
                cantrip: {
                    name: 'Aether Spellbomb: draw a card', manaCost: '1', sacrificeSourceCost: true,
                    resolveEffect: (_state, instance, _c, _targets) => [
                        { type: 'DRAW_CARD', payload: { playerId: instance.counters!.controller as string } },
                    ],
                },
            },
        } satisfies MtgCardDef;
