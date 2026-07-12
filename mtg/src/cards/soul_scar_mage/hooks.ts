/** Bespoke hooks for soul_scar_mage (data half in card.json).
 *  Prowess is the shared swiftspear kit; the damage→counters replacement is
 *  the MTG_REPLACEMENTS entry 'soul_scar_wither' (utils.ts), declared as def
 *  data via card.json "replacements". */
import { MtgCardDef } from '../../types.js';
import { swiftspearProwess } from '../../utils.js';

export const triggers: NonNullable<MtgCardDef['triggers']> = { prowess: swiftspearProwess.trigger };
export const abilities: NonNullable<MtgCardDef['abilities']> = { prowess: swiftspearProwess.ability };
export const modifiers: NonNullable<MtgCardDef['modifiers']> = { prowess_buff: swiftspearProwess.modifier };
