import { findEntity } from '../../../../engine/index.js';
import { GameAction } from '../../../../engine/types.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { expireSourceNotOnBattlefield, mintCreatureTokens } from '../../utils.js';

export const carnage_interpreter = {
            id: 'carnage_interpreter', name: 'Carnage Interpreter', types: ['creature'], manaCost: '1(BR)(BR)',
            text: 'When this creature enters, discard your hand, then investigate four times. (To investigate, create a Clue token. It\'s an artifact with "{2}, Sacrifice this token: Draw a card.")\nAs long as you have one or fewer cards in hand, this creature gets +2/+2 and has menace.',
            subtypes: ['Devil', 'Detective'], power: 3, toughness: 3,
            staticAbilities: ['low_hand_menace'],
            triggers: {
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
            },
            modifiers: {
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
            },
        } satisfies MtgCardDef;
