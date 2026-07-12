/** Bespoke hooks for faerie_mastermind — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity } from '@cardinal/engine/engine/index.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { expireSourceNotOnBattlefield } from '../../utils.js';

export const validateCast: NonNullable<MtgCardDef['validateCast']> = () => true;

 // Flash
export const triggers: NonNullable<MtgCardDef['triggers']> = {
                second_draw: {
                    // "Whenever an opponent draws their SECOND card each turn":
                    // keyed on the CARD_DRAWN ordinal — exact by construction
                    // (fires once per turn per opponent, even when both draws
                    // arrive in one chained batch; a settle-time latch counted
                    // stale and double-fired).
                    on: 'CARD_DRAWN',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action) => {
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        const drawer = (action.payload?.playerId as string | undefined) ?? '';
                        if (!controller || !drawer || drawer === controller) return [];
                        if ((action.payload?.ordinal as number | undefined) !== 2) return [];
                        return [{ type: 'DRAW_CARD', payload: { playerId: controller } }];
                    },
                },
            };

export const abilities: NonNullable<MtgCardDef['abilities']> = {
                refresh: {
                    name: 'Faerie Mastermind: each player draws a card',
                    text: '{3}{U}: Each player draws a card.',
                    manaCost: '3U',
                    resolveEffect: (state) => state.players.map(p => ({ type: 'DRAW_CARD', payload: { playerId: p } })),
                },
            };
