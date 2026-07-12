/** Bespoke hooks for tamiyo_inquisitive_student — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity } from '@cardinal/engine/engine/index.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { exileAndReturnTransformed, expireSourceNotOnBattlefield, mintCreatureTokens } from '../../utils.js';

export const triggers: NonNullable<MtgCardDef['triggers']> = {
                investigate: {
                    on: 'DECLARE_ATTACKERS',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        if (!((action.payload?.attackerIds as string[] | undefined) ?? []).includes(self.id)) return [];
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)!.playerId!;
                        return mintCreatureTokens(state, 'clue_token', controller, 1, { uniq: index });
                    },
                },
                awakening: {
                    on: 'CARD_DRAWN',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, _index) => {
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller || action.payload?.playerId !== controller) return [];
                        if ((action.payload?.ordinal as number | undefined) !== 3) return [];
                        return exileAndReturnTransformed(state, self.id, 'tamiyo_seasoned_scholar', controller);
                    },
                },
            };
