/** Bespoke hooks for otter_token — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { MtgCardDef } from '../../types.js';
import { otterProwess } from '../shared/builders.js';

export const triggers: NonNullable<MtgCardDef['triggers']> = { prowess: otterProwess.trigger };

export const abilities: NonNullable<MtgCardDef['abilities']> = { prowess: otterProwess.ability };

export const modifiers: NonNullable<MtgCardDef['modifiers']> = { prowess_buff: otterProwess.modifier };
