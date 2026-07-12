/** Bespoke hooks for candelabra_of_tawnos — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity, modifyEntityCounter } from '@cardinal/engine/engine/index.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { currentTypes } from '../../utils.js';

export const abilities: NonNullable<MtgCardDef['abilities']> = {
                untap: {
                    name: 'Candelabra of Tawnos: Untap X target lands',
                    manaCost: 'X', tapCost: true, xTargets: true,
                    validateTargets: (state, targets) => {
                        if (targets.length === 0) return 'Requires at least one target land.';
                        if (new Set(targets).size !== targets.length) return 'Targets must be distinct.';
                        for (const t of targets) {
                            const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, t);
                            if (!loc || loc.fieldName !== 'battlefield'
                                || !currentTypes(state, loc.entity as MtgCardInstance).includes('land')) {
                                return `'${t}' is not a land on the battlefield.`;
                            }
                        }
                        return true;
                    },
                    resolveEffect: (_state, _instance, _controller, targets) =>
                        targets.map(t => modifyEntityCounter({ entityId: t, counterKey: 'tapped', operation: 'set', value: false })),
                },
            };
