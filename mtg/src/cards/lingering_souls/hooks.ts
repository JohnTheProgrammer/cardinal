/** Bespoke hooks for lingering_souls — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity } from '@cardinal/engine/engine/index.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { mintCreatureTokens } from '../../utils.js';

export const alternateCosts: NonNullable<MtgCardDef['alternateCosts']> = {
                flashback: {
                    name: 'Flashback {1}{B}', cost: { mana: '1B' },
                    available: (state, card) => {
                        const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, card.id);
                        return loc?.fieldName === 'graveyard' ? true : 'Flashback casts from the graveyard.';
                    },
                },
            };

export const resolveEffect: NonNullable<MtgCardDef['resolveEffect']> = (state, _i, controllerId, _targets) =>
                mintCreatureTokens(state, 'spirit_token_11', controllerId, 2);
