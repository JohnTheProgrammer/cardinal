/** Bespoke hooks for nethergoyf — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity } from '@cardinal/engine/engine/index.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { cardTypeCountInGraveyards } from '../../utils.js';

export const alternateCosts: NonNullable<MtgCardDef['alternateCosts']> = {
                escape: {
                    name: 'Escape — {2}{B}, exile other cards with four or more card types among them',
                    // "Any number ... with four or more card types among
                    // them": count is a MINIMUM and the types quality is
                    // checked over the chosen ids by the payment kind itself.
                    cost: { mana: '2B', exileFromGraveyard: { count: 4, min: true, minTypes: 4 } },
                    available: (state, card) => {
                        const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, card.id);
                        return loc?.fieldName === 'graveyard' ? true : 'Escape casts from the graveyard.';
                    },
                },
            };

export const modifiers: NonNullable<MtgCardDef['modifiers']> = {
                goyf_cda: {
                    layer: '7a',
                    calculatePower: (_b, state, target) => {
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, target.id)?.playerId;
                        return controller ? cardTypeCountInGraveyards(state, [controller]) : 0;
                    },
                    calculateToughness: (_b, state, target) => {
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, target.id)?.playerId;
                        return (controller ? cardTypeCountInGraveyards(state, [controller]) : 0) + 1;
                    },
                },
            };
