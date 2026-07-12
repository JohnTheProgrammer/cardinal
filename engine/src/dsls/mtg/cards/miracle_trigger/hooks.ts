/** Bespoke hooks for miracle_trigger — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { MtgCardDef } from '../../types.js';
import { postChoice } from '../../utils.js';

export const resolveEffect: NonNullable<MtgCardDef['resolveEffect']> = (state, instance, controllerId) => {
                const sourceId = instance.counters?.source as string;
                if (!sourceId) return [];
                const handCard = (state.fields.hand[controllerId] || []).find(c => c.id === sourceId);
                if (!handCard) return []; // Must still be in hand
                return postChoice(state, 'miracle_cast', controllerId, { source: sourceId }, sourceId);
            };
