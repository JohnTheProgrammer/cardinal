import { findEntity } from '../../../../engine/index.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { expireSourceNotOnBattlefield, mintCreatureTokens } from '../../utils.js';

export const sentinel_of_the_nameless_city = {
            id: 'sentinel_of_the_nameless_city', name: 'Sentinel of the Nameless City', types: ['creature'], manaCost: '2G',
            text: 'Vigilance. Whenever this creature enters or attacks, create a Map token.',
            subtypes: ['Merfolk', 'Warrior', 'Scout'], power: 3, toughness: 4, vigilance: true,
            triggers: {
                chart: {
                    on: ['PERMANENT_ENTERED', 'DECLARE_ATTACKERS'],
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller) return [];
                        if (action.type === 'PERMANENT_ENTERED' && (action.payload?.entityId as string | undefined) !== self.id) return [];
                        if (action.type === 'DECLARE_ATTACKERS' && !((action.payload?.attackerIds as string[] | undefined) ?? []).includes(self.id)) return [];
                        return mintCreatureTokens(state, 'map_token', controller, 1, { uniq: index });
                    },
                },
            },
        } satisfies MtgCardDef;
