/** Bespoke hooks for carnage_interpreter — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity } from '@cardinal/engine/engine/index.js';
import { GameAction } from '@cardinal/engine/engine/types.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { expireSourceNotOnBattlefield, mintCreatureTokens } from '../../utils.js';

export const triggers: NonNullable<MtgCardDef['triggers']> = {
                interpret: {
                    on: 'PERMANENT_ENTERED',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        if ((action.payload?.entityId as string | undefined) !== self.id) return [];
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller) return [];
                        return [
                            ...(state.fields.hand[controller] || []).map(c =>
                                ({ type: 'DISCARD_CARD', payload: { playerId: controller, cardId: c.id } } as GameAction)),
                            ...mintCreatureTokens(state, 'clue_token', controller, 4, { uniq: index }),
                        ];
                    },
                },
            };

export const modifiers: NonNullable<MtgCardDef['modifiers']> = {
                low_hand_menace: {
                    aura: true,
                    calculatePower: (base: number) => base + 2,
                    calculateToughness: (base: number) => base + 2,
                    grantKeywords: ['menace'],
                    // Self + "one or fewer cards in hand" (Krang rule: a hand-size
                    // read, not a live-type fold). Off-condition → a plain 3/3.
                    matchTarget: (state, source, target) => {
                        if (target.id !== source.id) return false;
                        const ctrl = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, source.id)?.playerId;
                        return !!ctrl && (state.fields.hand[ctrl] || []).length <= 1;
                    },
                },
            };
