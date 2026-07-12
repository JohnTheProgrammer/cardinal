/** Bespoke hooks for ignoble_hierarch — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { MtgCardDef } from '../../types.js';
import { exaltedTrigger } from '../shared/builders.js';

export const triggers: NonNullable<MtgCardDef['triggers']> = { exalted: exaltedTrigger('ignoble_hierarch') };

export const modifiers: NonNullable<MtgCardDef['modifiers']> = { exalted_boost: { calculatePower: (b: number) => b + 1, calculateToughness: (b: number) => b + 1, untilEndOfTurn: true } };
