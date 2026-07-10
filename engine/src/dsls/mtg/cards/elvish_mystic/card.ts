import { MtgCardDef } from '../../types.js';

export const elvish_mystic = {
            id: 'elvish_mystic', name: 'Elvish Mystic', types: ['creature'], manaCost: 'G',
            text: '{T}: Add {G}.', subtypes: ['Elf', 'Druid'], power: 1, toughness: 1, producesMana: 'G',
        } satisfies MtgCardDef;
