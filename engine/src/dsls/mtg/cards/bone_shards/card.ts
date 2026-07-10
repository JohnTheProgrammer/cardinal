import { MtgCardDef } from '../../types.js';
import { destroyPermanent, targetCreatureOrPlaneswalker } from '../../utils.js';

export const bone_shards = {
            id: 'bone_shards', name: 'Bone Shards', types: ['sorcery'], manaCost: 'B',
            text: 'As an additional cost to cast this spell, sacrifice a creature or discard a card. Destroy target creature or planeswalker.',
            requiresMethod: true,
            alternateCosts: {
                sac: { name: 'Sacrifice a creature', cost: { mana: 'B', sacrifice: { count: 1, type: 'creature' } } },
                disc: { name: 'Discard a card', cost: { mana: 'B', discard: { count: 1 } } },
            },
            validateTargets: targetCreatureOrPlaneswalker,
            resolveEffect: (state, _i, _c, targets) => destroyPermanent(state, targets[0]!),
        } satisfies MtgCardDef;
