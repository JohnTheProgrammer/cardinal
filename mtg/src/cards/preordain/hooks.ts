/** Bespoke hooks for preordain — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { MtgCardDef } from '../../types.js';
import { scryActions, scryChoiceDef } from '../../utils.js';

export const resolveEffect: NonNullable<MtgCardDef['resolveEffect']> = (state, instance, controllerId, _targets) =>
                scryActions(state, 'preordain', controllerId, 2, instance.id);

export const choices: NonNullable<MtgCardDef['choices']> = { scry: scryChoiceDef(2, { thenDraw: 1, cardId: 'preordain' }) };
