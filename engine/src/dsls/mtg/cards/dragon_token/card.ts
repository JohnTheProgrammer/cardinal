import { findEntity } from '../../../../engine/index.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { addFloatingMana, expireSourceNotOnBattlefield } from '../../utils.js';

export const dragon_token = {
            id: 'dragon_token', name: 'Dragon', types: ['creature'], isToken: true,
            text: 'Flying, firebending 4', colors: ['R'], subtypes: ['Dragon'], power: 4, toughness: 4, flying: true,
            triggers: {
                firebend: {
                    on: 'DECLARE_ATTACKERS',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, _index) => {
                        if (!((action.payload?.attackerIds as string[] | undefined) ?? []).includes(self.id)) return [];
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)!.playerId!;
                        // Firebending mana rides BOTH pools: the floating pool
                        // it is spent from, and the combat floor that step
                        // boundaries retain until end of combat (emptyManaPools).
                        return [
                            addFloatingMana(controller, 'RRRR'),
                            addFloatingMana(controller, 'RRRR', 'floating_mana_combat'),
                        ];
                    },
                },
            },
        } satisfies MtgCardDef;
