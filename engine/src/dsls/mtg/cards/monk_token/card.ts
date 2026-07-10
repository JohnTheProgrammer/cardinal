import { MtgCardDef } from '../../types.js';
import { monkProwess } from '../../utils.js';

/** Jaya's +1 token: a 1/1 red Monk with prowess (the kit's 3rd client). */
export const monk_token = {
            id: 'monk_token', name: 'Monk', types: ['creature'], isToken: true,
            art: 'jaya_fiery_negotiator',
            text: 'Prowess',
            colors: ['R'], subtypes: ['Monk'], power: 1, toughness: 1,
            triggers: { prowess: monkProwess.trigger },
            abilities: { prowess: monkProwess.ability },
            modifiers: { prowess_buff: monkProwess.modifier },
        } satisfies MtgCardDef;
