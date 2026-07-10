import { findEntity } from '../../../../engine/index.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { expireSourceNotOnBattlefield } from '../../utils.js';

/**
         * Faerie Mastermind — 2/1 Flash Flying. "Whenever an opponent draws
         * their second card each turn, you draw a card. {3}{U}: Each player
         * draws a card." The draw-tracking client: DRAW_CARD counts real draws
         * into `cards_drawn_this_turn` (reset at untap), and the trigger reads
         * it at settle with a once-per-turn latch (an `activations_` counter,
         * swept at cleanup) — a settle-time approximation that is exact for
         * two players, where only one opponent exists. The ability's "each
         * player draws" enqueues sibling draws deliberately: different
         * players' libraries are independent, so the simultaneity law permits it.
         */
export const faerie_mastermind = {
            id: 'faerie_mastermind', name: 'Faerie Mastermind', types: ['creature'], manaCost: '1U',
            text: 'Flash. Flying. Whenever an opponent draws their second card each turn, you draw a card. {3}{U}: Each player draws a card.',
            subtypes: ['Faerie', 'Rogue'], power: 2, toughness: 1, flying: true,
            validateCast: () => true, // Flash
            triggers: {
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
            },
            abilities: {
                refresh: {
                    name: 'Faerie Mastermind: each player draws a card',
                    text: '{3}{U}: Each player draws a card.',
                    manaCost: '3U',
                    resolveEffect: (state) => state.players.map(p => ({ type: 'DRAW_CARD', payload: { playerId: p } })),
                },
            },
        } satisfies MtgCardDef;
