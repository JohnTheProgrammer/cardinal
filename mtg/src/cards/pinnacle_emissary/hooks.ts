/** Bespoke hooks for pinnacle_emissary — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity, getCardBehavior } from '@cardinal/engine/engine/index.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { expireSourceNotOnBattlefield, mintCreatureTokens, warpKit } from '../../utils.js';

export const triggers: NonNullable<MtgCardDef['triggers']> = {
                ...warpKit('pinnacle_emissary'),
                assemble: {
                    on: 'SPELL_CAST',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller || action.payload?.playerId !== controller) return [];
                        const castId = action.payload?.cardId as string | undefined;
                        const cast = castId ? findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, castId) : null;
                        if (!cast || !getCardBehavior(getMtgDsl(), cast.entity as MtgCardInstance).types.includes('artifact')) return [];
                        return mintCreatureTokens(state, 'drone_token', controller, 1, { uniq: index });
                    },
                },
            };
