import { MtgCardDef } from '../../types.js';
import { exaltedTrigger } from '../shared/builders.js';

export const ignoble_hierarch = {
            id: 'ignoble_hierarch', name: 'Ignoble Hierarch', types: ['creature'], manaCost: 'G',
            text: 'Exalted. {T}: Add {B}, {R}, or {G}.',
            subtypes: ['Goblin', 'Shaman'], power: 0, toughness: 1,
            manaAbilities: { b: { produces: 'B' }, r: { produces: 'R' }, g: { produces: 'G' } },
            triggers: { exalted: exaltedTrigger('ignoble_hierarch') },
            modifiers: { exalted_boost: { calculatePower: (b: number) => b + 1, calculateToughness: (b: number) => b + 1, untilEndOfTurn: true } },
        } satisfies MtgCardDef;
