import { findEntity } from '../../../../engine/index.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';

/** Bloodbraid Challenger — the first cascade client (CAST-executor
         *  rider + shared 'cascade' choice) plus Phlage-shaped escape. */
export const bloodbraid_challenger = {
            id: 'bloodbraid_challenger', name: 'Bloodbraid Challenger', types: ['creature'], manaCost: '3RG',
            text: 'Cascade\nHaste\nEscape—{3}{R}{G}, Exile three other cards from your graveyard. (You may cast this card from your graveyard for its escape cost.)',
            subtypes: ['Elf', 'Berserker'], colors: ['R', 'G'], power: 4, toughness: 3, haste: true,
            cascade: true,
            graveyardCasting: { method: 'escape' },
            alternateCosts: {
                escape: {
                    name: 'Escape — {3}{R}{G}, exile three other cards from your graveyard',
                    cost: { mana: '3RG', exileFromGraveyard: { count: 3 } },
                    available: (state, card) => {
                        const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, card.id);
                        return loc?.fieldName === 'graveyard' ? true : 'Escape casts from the graveyard.';
                    },
                },
            },
        } satisfies MtgCardDef;
