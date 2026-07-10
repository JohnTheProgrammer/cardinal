import { MtgCardDef } from '../../types.js';

export const llanowar_elves = {
            id: 'llanowar_elves', name: 'Llanowar Elves', types: ['creature'], manaCost: 'G',
            text: '{T}: Add {G}.', subtypes: ['Elf', 'Druid'], power: 1, toughness: 1, producesMana: 'G',
        } satisfies MtgCardDef;
