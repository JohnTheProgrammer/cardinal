import { equipmentDef } from '../shared/builders.js';

export const lavaspur_boots = equipmentDef({
            id: 'lavaspur_boots', name: 'Lavaspur Boots', manaCost: '1', equipCost: '1',
            text: 'Equipped creature gets +1/+0 and has haste and ward {1}. Equip {1}',
            power: 1, grants: ['haste'], grantWard: 1,
        });
