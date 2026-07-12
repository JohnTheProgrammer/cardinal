/** Bespoke hooks for deep_cavern_bat — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { MtgCardDef } from '../../types.js';
import { handJailEntryTrigger, handJailPickChoice, handJailReleaseTrigger } from '../shared/builders.js';

export const triggers: NonNullable<MtgCardDef['triggers']> = {
                seize: handJailEntryTrigger('deep_cavern_bat', 'exile'),
                release: handJailReleaseTrigger(),
            };

export const choices: NonNullable<MtgCardDef['choices']> = {
                exile: handJailPickChoice('deep_cavern_bat', true),
            };
