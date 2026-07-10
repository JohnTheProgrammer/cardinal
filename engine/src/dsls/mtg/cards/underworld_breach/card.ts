import { findEntity } from '../../../../engine/index.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { expireSourceNotOnBattlefield } from '../../utils.js';
import { moveEntity } from '../../writes.js';

export const underworld_breach = {
            id: 'underworld_breach', name: 'Underworld Breach', types: ['enchantment'], manaCost: '1R',
            text: "Each nonland card in your graveyard has escape. The escape cost is equal to the card's mana cost plus exile three other cards from your graveyard. At the beginning of the end step, sacrifice this enchantment.",
            grantsGraveyardEscape: true,
            triggers: {
                closing: {
                    on: 'END_STEP_BEGAN',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, _action, _index) => {
                        const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id);
                        if (!loc || loc.fieldName !== 'battlefield') return [];
                        return [moveEntity({ entityId: self.id, toField: 'graveyard', toPlayerId: (self.owner as string | undefined) ?? loc.playerId! })];
                    },
                },
            },
        } satisfies MtgCardDef;
