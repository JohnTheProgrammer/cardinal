/** Bespoke hooks for monastery_swiftspear — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { MtgCardDef } from '../../types.js';
import { swiftspearProwess } from '../../utils.js';

export const triggers: NonNullable<MtgCardDef['triggers']> = { prowess: swiftspearProwess.trigger };

export const abilities: NonNullable<MtgCardDef['abilities']> = { prowess: swiftspearProwess.ability };

export const modifiers: NonNullable<MtgCardDef['modifiers']> = { prowess_buff: swiftspearProwess.modifier };
