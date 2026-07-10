import { MtgCardDef } from '../../types.js';

export const blightsteel_colossus = {
            id: 'blightsteel_colossus', name: 'Blightsteel Colossus', types: ['artifact', 'creature'], manaCost: '12',
            text: 'Trample, infect, indestructible. If Blightsteel Colossus would be put into a graveyard from anywhere, reveal Blightsteel Colossus and shuffle it into its owner\'s library instead.',
            subtypes: ['Phyrexian', 'Golem'], power: 11, toughness: 11,
            trample: true, infect: true, indestructible: true,
            shuffleBackToLibrary: true,
        } satisfies MtgCardDef;
