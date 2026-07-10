import { MtgCardDef } from '../../types.js';
import { exaltedTrigger } from '../shared/builders.js';

export const noble_hierarch = {
            id: 'noble_hierarch', name: 'Noble Hierarch', types: ['creature'], manaCost: 'G',
            text: 'Exalted. {T}: Add {G}, {W}, or {U}.',
            subtypes: ['Human', 'Druid'], power: 0, toughness: 1,
            manaAbilities: { g: { produces: 'G' }, w: { produces: 'W' }, u: { produces: 'U' } },
            triggers: { exalted: exaltedTrigger('noble_hierarch') },
            modifiers: { exalted_boost: { calculatePower: (b: number) => b + 1, calculateToughness: (b: number) => b + 1, untilEndOfTurn: true } },
        } satisfies MtgCardDef;
