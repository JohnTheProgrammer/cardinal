import { MtgCardDef } from '../../types.js';
import { handJailEntryTrigger, handJailPickChoice, handJailReleaseTrigger } from '../shared/builders.js';

export const deep_cavern_bat = {
            id: 'deep_cavern_bat', name: 'Deep-Cavern Bat', types: ['creature'], manaCost: '1B',
            text: 'Flying, lifelink\nWhen this creature enters, look at target opponent\'s hand. You may exile a nonland card from it until this creature leaves the battlefield.',
            subtypes: ['Bat'], colors: ['B'], power: 1, toughness: 1, flying: true, lifelink: true,
            triggers: {
                seize: handJailEntryTrigger('deep_cavern_bat', 'exile'),
                release: handJailReleaseTrigger(),
            },
            choices: {
                exile: handJailPickChoice('deep_cavern_bat', true),
            },
        } satisfies MtgCardDef;
