import { findEntity } from '../../../../engine/index.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { expireSourceNotOnBattlefield, mintCreatureTokens } from '../../utils.js';

export const generous_ent = {
            id: 'generous_ent', name: 'Generous Ent', types: ['creature'], manaCost: '5G',
            text: 'Reach. When this creature enters, create a Food token. Forestcycling {1}.',
            subtypes: ['Treefolk'], power: 5, toughness: 7, reach: true,
            cycling: { cost: '1', search: { subtypes: ['Forest'] } },
            triggers: {
                feast: {
                    on: 'PERMANENT_ENTERED',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        if ((action.payload?.entityId as string | undefined) !== self.id) return [];
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)!.playerId!;
                        return mintCreatureTokens(state, 'food_token', controller, 1, { uniq: index });
                    },
                },
            },
        } satisfies MtgCardDef;
