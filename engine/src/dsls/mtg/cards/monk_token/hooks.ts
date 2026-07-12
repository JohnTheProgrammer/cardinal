/** Bespoke hooks for monk_token — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { MtgCardDef } from '../../types.js';
import { monkProwess } from '../../utils.js';

export const triggers: NonNullable<MtgCardDef['triggers']> = { prowess: monkProwess.trigger };

export const abilities: NonNullable<MtgCardDef['abilities']> = { prowess: monkProwess.ability };

export const modifiers: NonNullable<MtgCardDef['modifiers']> = { prowess_buff: monkProwess.modifier };
