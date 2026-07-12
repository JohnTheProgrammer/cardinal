/** Bespoke hooks for monk_prowess_token — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { MtgCardDef } from '../../types.js';
import { cutterMonkProwess } from '../shared/builders.js';

export const triggers: NonNullable<MtgCardDef['triggers']> = { prowess: cutterMonkProwess.trigger };

export const abilities: NonNullable<MtgCardDef['abilities']> = { prowess: cutterMonkProwess.ability };

export const modifiers: NonNullable<MtgCardDef['modifiers']> = { prowess_buff: cutterMonkProwess.modifier };
