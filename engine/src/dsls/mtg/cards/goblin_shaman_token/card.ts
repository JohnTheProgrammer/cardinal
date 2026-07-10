import { findEntity } from '../../../../engine/index.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { expireSourceNotOnBattlefield, mintCreatureTokens } from '../../utils.js';

export const goblin_shaman_token = {
            id: 'goblin_shaman_token', name: 'Goblin Shaman', types: ['creature'], isToken: true,
            text: 'Whenever this token attacks, create a Treasure token.', colors: ['R'],
            subtypes: ['Goblin', 'Shaman'], power: 2, toughness: 2,
            triggers: {
                loot_march: {
                    on: 'DECLARE_ATTACKERS',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        if (!((action.payload?.attackerIds as string[] | undefined) ?? []).includes(self.id)) return [];
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        return controller ? mintCreatureTokens(state, 'treasure_token', controller, 1, { uniq: index }) : [];
                    },
                },
            },
        } satisfies MtgCardDef;
