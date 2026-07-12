/** Bespoke hooks for tempest_djinn — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity, getCardBehavior } from '@cardinal/engine/engine/index.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';

export const modifiers: NonNullable<MtgCardDef['modifiers']> = {
                island_boost: {
                    calculatePower: (base, state, target) => {
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, target.id)?.playerId;
                        if (!controller) return base;
                        const islands = (state.fields.battlefield[controller] || []).filter(c => {
                            const b = getCardBehavior(getMtgDsl(), c);
                            return (b.supertypes ?? []).includes('Basic') && (b.subtypes ?? []).includes('Island');
                        }).length;
                        return base + islands;
                    },
                },
            };
