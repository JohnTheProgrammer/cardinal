import { findEntity } from '../../../../engine/index.js';
import { GameAction } from '../../../../engine/types.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { expireSourceNotOnBattlefield, grantedCastActive } from '../../utils.js';

export const anjes_ravager = {
            id: 'anjes_ravager', name: "Anje's Ravager", types: ['creature'], manaCost: '2R',
            text: 'This creature attacks each combat if able. Whenever this creature attacks, discard your hand, then draw three cards. Madness {1}{R}',
            subtypes: ['Vampire', 'Berserker'], power: 3, toughness: 3,
            madness: true, mustAttack: true,
            alternateCosts: {
                madness: {
                    name: 'Madness {1}{R}', cost: { mana: '1R' },
                    available: (state, card) => grantedCastActive(state, card)
                        && card.counters?.grantedCastMethod === 'madness'
                        ? true : 'Madness is only available from its discard window.',
                },
            },
            triggers: {
                rampage: {
                    on: 'DECLARE_ATTACKERS',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action) => {
                        if (!((action.payload?.attackerIds as string[] | undefined) ?? []).includes(self.id)) return [];
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller) return [];
                        return [
                            ...(state.fields.hand[controller] || []).map(c =>
                                ({ type: 'DISCARD_CARD', payload: { playerId: controller, cardId: c.id } } as GameAction)),
                            { type: 'DRAW_CARD', payload: { playerId: controller, count: 3 } },
                        ];
                    },
                },
            },
        } satisfies MtgCardDef;
