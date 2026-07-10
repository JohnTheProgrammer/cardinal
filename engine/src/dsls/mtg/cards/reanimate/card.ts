import { getCardBehavior } from '../../../../engine/index.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef } from '../../types.js';
import { enterBattlefield, manaValue } from '../../utils.js';
import { modifyCounter } from '../../writes.js';

export const reanimate = {
            id: 'reanimate', name: 'Reanimate', types: ['sorcery'], manaCost: 'B',
            text: "Put target creature card from a graveyard onto the battlefield under your control. You lose life equal to that card's mana value.",
            validateTargets: (state, targets) => {
                if (targets.length !== 1) return 'Requires exactly one target creature card in a graveyard.';
                for (const p of state.players) {
                    const card = (state.fields.graveyard[p] || []).find(c => c.id === targets[0]);
                    if (card) {
                        return getCardBehavior(getMtgDsl(), card).types.includes('creature')
                            ? true : `'${card.name}' is not a creature card.`;
                    }
                }
                return `'${targets[0]}' is not in a graveyard.`;
            },
            resolveEffect: (state, _i, controllerId, targets) => {
                for (const p of state.players) {
                    const card = (state.fields.graveyard[p] || []).find(c => c.id === targets[0]);
                    if (card) {
                        return [
                            ...enterBattlefield(state, card, controllerId),
                            modifyCounter({ counterId: 'health', playerId: controllerId, operation: 'add', value: -manaValue(getCardBehavior(getMtgDsl(), card)) }),
                        ];
                    }
                }
                return [];
            },
        } satisfies MtgCardDef;
