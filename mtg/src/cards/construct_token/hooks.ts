/** Bespoke hooks for construct_token — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity } from '@cardinal/engine/engine/index.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { currentTypes } from '../../utils.js';

export const modifiers: NonNullable<MtgCardDef['modifiers']> = {
                assembly: {
                    calculatePower: (b, state, target) => {
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, target.id)?.playerId;
                        return b + (controller ? (state.fields.battlefield[controller] || []).filter(c => currentTypes(state, c).includes('artifact')).length : 0);
                    },
                    calculateToughness: (b, state, target) => {
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, target.id)?.playerId;
                        return b + (controller ? (state.fields.battlefield[controller] || []).filter(c => currentTypes(state, c).includes('artifact')).length : 0);
                    },
                },
            };
