import { MtgCardDef } from '../../types.js';
import { handJailEntryTrigger, handJailPickChoice, handJailReleaseTrigger } from '../shared/builders.js';

/** Hand-exile jail cluster (handJail* helpers): exile a nonland card
         *  from an opponent's hand on ETB, return it to hand when the source
         *  leaves. Tidehollow's exile is mandatory; the Bat's is optional. */
export const tidehollow_sculler = {
            id: 'tidehollow_sculler', name: 'Tidehollow Sculler', types: ['artifact', 'creature'], manaCost: 'WB',
            text: 'When this creature enters, target opponent reveals their hand and you choose a nonland card from it. Exile that card.\nWhen this creature leaves the battlefield, return the exiled card to its owner\'s hand.',
            subtypes: ['Zombie'], colors: ['W', 'B'], power: 2, toughness: 2,
            triggers: {
                seize: handJailEntryTrigger('tidehollow_sculler', 'exile'),
                release: handJailReleaseTrigger(),
            },
            choices: {
                exile: handJailPickChoice('tidehollow_sculler', false),
            },
        } satisfies MtgCardDef;
