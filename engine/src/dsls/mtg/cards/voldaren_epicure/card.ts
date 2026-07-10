import { findEntity } from '../../../../engine/index.js';
import { GameAction } from '../../../../engine/types.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { expireSourceNotOnBattlefield, mintCreatureTokens } from '../../utils.js';

export const voldaren_epicure = {
            id: 'voldaren_epicure', name: 'Voldaren Epicure', types: ['creature'], manaCost: 'R',
            text: 'When this creature enters, it deals 1 damage to each opponent. Create a Blood token.',
            subtypes: ['Vampire'], power: 1, toughness: 1,
            triggers: {
                feast: {
                    on: 'PERMANENT_ENTERED',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        if ((action.payload?.entityId as string | undefined) !== self.id) return [];
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)!.playerId!;
                        return [
                            ...state.players.filter(p => p !== controller).map(p =>
                                ({ type: 'DAMAGE_TARGET', payload: { targetId: p, amount: 1, sourceId: self.id } } as GameAction)),
                            ...mintCreatureTokens(state, 'blood_token', controller, 1, { uniq: index }),
                        ];
                    },
                },
            },
        } satisfies MtgCardDef;
