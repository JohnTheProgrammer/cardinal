import { findEntity } from '../../../../engine/index.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { cardTypeCountInGraveyards } from '../../utils.js';

export const nethergoyf = {
            id: 'nethergoyf', name: 'Nethergoyf', types: ['creature'], manaCost: 'B',
            text: "Nethergoyf's power is equal to the number of card types among cards in your graveyard and its toughness is equal to that number plus 1. Escape—{2}{B}, Exile any number of other cards from your graveyard with four or more card types among them.",
            subtypes: ['Lhurgoyf'], power: 0, toughness: 1,
            staticAbilities: ['goyf_cda'],
            graveyardCasting: { method: 'escape' },
            alternateCosts: {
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
            },
            modifiers: {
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
            },
        } satisfies MtgCardDef;
