import { findEntity } from '@cardinal/engine/engine/index.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { currentTypes } from '../../utils.js';
import { equipmentDef, livingWeaponTrigger } from '../shared/builders.js';

export const nettlecyst = equipmentDef({
            id: 'nettlecyst', name: 'Nettlecyst', manaCost: '3', equipCost: '2',
            text: 'Living weapon. Equipped creature gets +1/+1 for each artifact and/or enchantment you control. Equip {2}',
            modifiers: {
                cyst_boost: {
                    aura: true,
                    matchTarget: (state, source, target) =>
                        (findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, source.id)?.entity as MtgCardInstance | undefined)?.counters?.attachedTo === target.id,
                    calculatePower: (b, state, target) => {
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, target.id)?.playerId;
                        if (!controller) return b;
                        const n = (state.fields.battlefield[controller] || []).filter(c => {
                            const t = currentTypes(state, c);
                            return t.includes('artifact') || t.includes('enchantment');
                        }).length;
                        return b + n;
                    },
                    calculateToughness: (b, state, target) => {
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, target.id)?.playerId;
                        if (!controller) return b;
                        const n = (state.fields.battlefield[controller] || []).filter(c => {
                            const t = currentTypes(state, c);
                            return t.includes('artifact') || t.includes('enchantment');
                        }).length;
                        return b + n;
                    },
                },
            },
            triggers: { living_weapon: livingWeaponTrigger() },
        });
