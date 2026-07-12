/** Bespoke hooks for revealing_eye — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity, revealEntity } from '@cardinal/engine/engine/index.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields, choiceTemplateId } from '../../types.js';
import { expireSourceNotOnBattlefield, postChoice } from '../../utils.js';

export const triggers: NonNullable<MtgCardDef['triggers']> = {
                glimpse: {
                    on: 'TRANSFORMED',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        if ((action.payload?.entityId as string | undefined) !== self.id) return [];
                        if ((action.payload?.into as string | undefined) !== 'revealing_eye') return [];
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        const opp = state.players.find(p => p !== controller);
                        if (!controller || !opp) return [];
                        return [
                            revealEntity({ field: 'hand', fieldPlayerId: opp, index: 0, amount: (state.fields.hand[opp] || []).length, toPlayers: 'all' }),
                            ...postChoice(state, choiceTemplateId('concealing_curtains', 'extract'), controller, { victim: opp }, index),
                        ];
                    },
                },
            };
