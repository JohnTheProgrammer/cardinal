/** Bespoke hooks for bloodbraid_challenger — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity } from '@cardinal/engine/engine/index.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';

export const alternateCosts: NonNullable<MtgCardDef['alternateCosts']> = {
                escape: {
                    name: 'Escape — {3}{R}{G}, exile three other cards from your graveyard',
                    cost: { mana: '3RG', exileFromGraveyard: { count: 3 } },
                    available: (state, card) => {
                        const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, card.id);
                        return loc?.fieldName === 'graveyard' ? true : 'Escape casts from the graveyard.';
                    },
                },
            };
