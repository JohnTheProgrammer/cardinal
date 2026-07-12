import { findEntity } from '@cardinal/engine/engine/index.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { expireSourceNotOnBattlefield, isCreatureNow } from '../../utils.js';
import { moveEntity } from '../../writes.js';
import { equipmentDef, livingWeaponTrigger } from '../shared/builders.js';

export const kaldra_compleat = equipmentDef({
            id: 'kaldra_compleat', name: 'Kaldra Compleat', manaCost: '7', equipCost: '7',
            text: 'Living weapon. Indestructible. Equipped creature gets +5/+5 and has first strike, trample, indestructible, haste, and "Whenever this creature deals combat damage to a creature, exile that creature." Equip {7}',
            power: 5, toughness: 5, grants: ['firstStrike', 'trample', 'indestructible', 'haste'],
            extra: { supertypes: ['Legendary'], indestructible: true },
            triggers: {
                living_weapon: livingWeaponTrigger(),
                banisher: {
                    on: 'DAMAGE_DEALT',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action) => {
                        const p = action.payload as { targetId: string; amount: number; sourceId?: string; combat?: boolean };
                        if (p.combat !== true || p.sourceId !== self.counters?.attachedTo) return [];
                        const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, p.targetId);
                        if (!loc || loc.fieldName !== 'battlefield' || !isCreatureNow(state, loc.entity as MtgCardInstance)) return [];
                        const victim = loc.entity as MtgCardInstance;
                        return [moveEntity({ entityId: victim.id, toField: 'exile', toPlayerId: (victim.owner as string | undefined) ?? loc.playerId! })];
                    },
                },
            },
        });
