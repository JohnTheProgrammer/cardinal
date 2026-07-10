import { findEntity } from '../../../../engine/index.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { expireSourceNotOnBattlefield } from '../../utils.js';
import { moveEntity } from '../../writes.js';

export const city_of_traitors = {
            id: 'city_of_traitors', name: 'City of Traitors', types: ['land'],
            text: 'When you play another land, sacrifice this land. {T}: Add {C}{C}.',
            manaAbilities: { cc: { produces: 'CC' } },
            triggers: {
                treachery: {
                    on: 'PLAY_LAND',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action) => {
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller || action.playerId !== controller) return [];
                        if ((action.payload?.cardId as string | undefined) === self.id) return [];
                        return [moveEntity({ entityId: self.id, toField: 'graveyard', toPlayerId: (self.owner as string | undefined) ?? controller })];
                    },
                },
            },
        } satisfies MtgCardDef;
