/** Bespoke hooks for reanimate — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { getCardBehavior } from '@cardinal/engine/engine/index.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef } from '../../types.js';
import { enterBattlefield, manaValue } from '../../utils.js';
import { modifyCounter } from '../../writes.js';

export const validateTargets: NonNullable<MtgCardDef['validateTargets']> = (state, targets) => {
                if (targets.length !== 1) return 'Requires exactly one target creature card in a graveyard.';
                for (const p of state.players) {
                    const card = (state.fields.graveyard[p] || []).find(c => c.id === targets[0]);
                    if (card) {
                        return getCardBehavior(getMtgDsl(), card).types.includes('creature')
                            ? true : `'${card.name}' is not a creature card.`;
                    }
                }
                return `'${targets[0]}' is not in a graveyard.`;
            };

export const resolveEffect: NonNullable<MtgCardDef['resolveEffect']> = (state, _i, controllerId, targets) => {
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
            };
