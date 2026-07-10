import { MtgCardDef } from '../../types.js';
import { targetCreatureOrPlaneswalker } from '../../utils.js';

export const mine_collapse = {
            id: 'mine_collapse', name: 'Mine Collapse', types: ['instant'], manaCost: '3R',
            text: "If it's your turn, you may sacrifice a Mountain rather than pay this spell's mana cost. Mine Collapse deals 5 damage to target creature or planeswalker.",
            alternateCosts: {
                cave_in: {
                    name: 'Sacrifice a Mountain (your turn only)',
                    available: (state, _card, casterId) =>
                        state.turnState.activePlayerId === casterId ? true : "Mine Collapse's alternative cost is only available on your turn.",
                    cost: { sacrifice: { subtype: 'Mountain', count: 1 } },
                },
            },
            validateTargets: targetCreatureOrPlaneswalker,
            resolveEffect: (_s, instance, _c, targets) => [
                { type: 'DAMAGE_TARGET', payload: { targetId: targets[0]!, amount: 5, sourceId: instance.id } },
            ],
        } satisfies MtgCardDef;
