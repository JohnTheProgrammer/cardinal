import { MtgCardDef } from '../../types.js';
import { cutterMonkProwess } from '../shared/builders.js';

export const monk_prowess_token = {
            id: 'monk_prowess_token', name: 'Monk', types: ['creature'], isToken: true,
            text: 'Prowess', colors: ['W'], subtypes: ['Monk'], power: 1, toughness: 1,
            triggers: { prowess: cutterMonkProwess.trigger },
            abilities: { prowess: cutterMonkProwess.ability },
            modifiers: { prowess_buff: cutterMonkProwess.modifier },
        } satisfies MtgCardDef;
