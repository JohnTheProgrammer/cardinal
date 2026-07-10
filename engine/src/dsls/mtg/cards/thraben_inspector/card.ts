import { findEntity } from '../../../../engine/index.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { expireSourceNotOnBattlefield, mintCreatureTokens } from '../../utils.js';

export const thraben_inspector = {
            id: 'thraben_inspector', name: 'Thraben Inspector', types: ['creature'], manaCost: 'W',
            text: 'When this creature enters, investigate.',
            subtypes: ['Human', 'Soldier'], power: 1, toughness: 2,
            triggers: {
                investigate: {
                    on: 'PERMANENT_ENTERED',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        if ((action.payload?.entityId as string | undefined) !== self.id) return [];
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)!.playerId!;
                        return mintCreatureTokens(state, 'clue_token', controller, 1, { uniq: index });
                    },
                },
            },
        } satisfies MtgCardDef;
