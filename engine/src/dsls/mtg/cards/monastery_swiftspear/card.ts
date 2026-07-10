import { MtgCardDef } from '../../types.js';
import { swiftspearProwess } from '../../utils.js';

/**
         * Monastery Swiftspear — Haste, Prowess. Complete: the prowess trigger
         * fires on each of the controller's noncreature casts and — per CR 603.3
         * — goes ON THE STACK as a triggered ability (respondable), resolving
         * into a +1/+1 until-end-of-turn modifier on the Swiftspear.
         */
export const monastery_swiftspear = {
            id: 'monastery_swiftspear', name: 'Monastery Swiftspear', types: ['creature'], manaCost: 'R',
            text: 'Haste. Prowess (Whenever you cast a noncreature spell, this creature gets +1/+1 until end of turn.)',
            subtypes: ['Human', 'Monk'],
            power: 1, toughness: 2, haste: true,
            triggers: { prowess: swiftspearProwess.trigger },
            abilities: { prowess: swiftspearProwess.ability },
            modifiers: { prowess_buff: swiftspearProwess.modifier },
        } satisfies MtgCardDef;
