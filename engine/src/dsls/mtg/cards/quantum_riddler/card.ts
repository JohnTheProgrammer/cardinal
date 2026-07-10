import { findEntity } from '../../../../engine/index.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { expireSourceNotOnBattlefield, warpKit } from '../../utils.js';

/** Quantum Riddler — a warp Sphinx (cast cheap, exiled at end step, recast
         *  later). The draw-doubling static rides the `quantum_draw` replacement
         *  (once per draw EVENT, gated on the fresh head — see MTG_REPLACEMENTS). */
export const quantum_riddler = {
            id: 'quantum_riddler', name: 'Quantum Riddler', types: ['creature'], manaCost: '3UU',
            text: 'Flying\nWhen this creature enters, draw a card.\nAs long as you have one or fewer cards in hand, if you would draw one or more cards, you draw that many cards plus one instead.\nWarp {1}{U}',
            subtypes: ['Sphinx'], power: 4, toughness: 6, flying: true,
            replacements: ['quantum_draw'],
            alternateCosts: {
                warp: { name: 'Warp {1}{U}', cost: { mana: '1U' } },
            },
            triggers: {
                ...warpKit('quantum_riddler'),
                riddle: {
                    on: 'PERMANENT_ENTERED',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, _index) => {
                        if ((action.payload?.entityId as string | undefined) !== self.id) return [];
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        return controller ? [{ type: 'DRAW_CARD', payload: { playerId: controller } }] : [];
                    },
                },
            },
        } satisfies MtgCardDef;
