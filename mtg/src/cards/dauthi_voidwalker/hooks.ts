/** Bespoke hooks for dauthi_voidwalker — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { modifyEntityCounter } from '@cardinal/engine/engine/index.js';
import { MtgCardDef } from '../../types.js';

export const abilities: NonNullable<MtgCardDef['abilities']> = {
                heist: {
                    name: 'Dauthi Voidwalker: play a voided card for free this turn',
                    tapCost: true, sacrificeSourceCost: true,
                    validateTargets: (state, targets, casterId) => {
                        if (targets.length !== 1) return 'Choose one exiled card with a void counter an opponent owns.';
                        for (const p of state.players) {
                            if (p === casterId) continue;
                            const card = (state.fields.exile[p] || []).find(c => c.id === targets[0]);
                            if (card) return card.counters?.voidCounter === true ? true : `'${card.name}' has no void counter.`;
                        }
                        return `'${targets[0]}' is not an exiled card an opponent owns.`;
                    },
                    resolveEffect: (state, _instance, controllerId, targets) => [
                        // Free play this turn: the granted-cast stamp (cost '')
                        // + impulse-style permission for lands.
                        modifyEntityCounter({ entityId: targets[0]!, counterKey: 'grantedCastCost', operation: 'set', value: '0' }),
                        modifyEntityCounter({ entityId: targets[0]!, counterKey: 'grantedCastTurn', operation: 'set', value: state.turnState.turnNumber }),
                        modifyEntityCounter({ entityId: targets[0]!, counterKey: 'impulsePlayableBy', operation: 'set', value: controllerId }),
                        modifyEntityCounter({ entityId: targets[0]!, counterKey: 'impulseTurn', operation: 'set', value: state.turnState.turnNumber }),
                    ],
                },
            };
