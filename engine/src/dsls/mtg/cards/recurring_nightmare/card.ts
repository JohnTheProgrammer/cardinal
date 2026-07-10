import { getCardBehavior } from '../../../../engine/index.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef } from '../../types.js';
import { enterBattlefield } from '../../utils.js';

export const recurring_nightmare = {
            id: 'recurring_nightmare', name: 'Recurring Nightmare', types: ['enchantment'], manaCost: '2B',
            text: 'Sacrifice a creature, Return this enchantment to its owner\'s hand: Return target creature card from your graveyard to the battlefield. Activate only as a sorcery.',
            abilities: {
                nightmare: {
                    name: 'Recurring Nightmare: swap a live creature for a dead one', sorceryOnly: true,
                    costComponents: { sacrifice: { count: 1, type: 'creature' } },
                    returnSourceToHandCost: true,
                    validateTargets: (state, targets, casterId) => {
                        if (targets.length !== 1) return 'Requires one target creature card in your graveyard.';
                        const card = (state.fields.graveyard[casterId] || []).find(c => c.id === targets[0]);
                        return card && getCardBehavior(getMtgDsl(), card).types.includes('creature')
                            ? true : `'${targets[0]}' is not a creature card in your graveyard.`;
                    },
                    resolveEffect: (state, instance, controllerId, targets) => {
                        // The bounce is a COST (returnSourceToHandCost), paid
                        // at activation — resolution only raises the dead.
                        const card = (state.fields.graveyard[controllerId] || []).find(c => c.id === targets[0]);
                        return card ? enterBattlefield(state, card, controllerId) : [];
                    },
                },
            },
        } satisfies MtgCardDef;
