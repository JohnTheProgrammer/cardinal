import { MtgCardDef } from '../../types.js';
import { otterProwess } from '../shared/builders.js';

export const otter_token = {
            id: 'otter_token', name: 'Otter', types: ['creature'], isToken: true,
            text: 'Prowess', colors: ['U', 'R'], subtypes: ['Otter'], power: 1, toughness: 1,
            triggers: { prowess: otterProwess.trigger },
            abilities: { prowess: otterProwess.ability },
            modifiers: { prowess_buff: otterProwess.modifier },
        } satisfies MtgCardDef;
