import { equipmentDef } from '../shared/builders.js';

export const lightning_greaves = equipmentDef({
            id: 'lightning_greaves', name: 'Lightning Greaves', manaCost: '2', equipCost: '0',
            text: 'Equipped creature has haste and shroud. Equip {0}',
            grants: ['haste', 'shroud'],
        });
