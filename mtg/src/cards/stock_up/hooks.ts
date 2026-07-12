/** Bespoke hooks for stock_up — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { revealEntity } from '@cardinal/engine/engine/index.js';
import { MtgCardDef } from '../../types.js';
import { postChoice } from '../../utils.js';

export const resolveEffect: NonNullable<MtgCardDef['resolveEffect']> = (state, instance, controllerId, _targets) => {
                const top = (state.fields.deck[controllerId] || []).slice(0, 5);
                if (top.length === 0) return [];
                return [
                    revealEntity({ field: 'deck', fieldPlayerId: controllerId, index: 0, amount: top.length, toPlayers: [controllerId] }),
                    ...postChoice(state, 'dig_hand_bottom', controllerId, { ids: top.map(c => c.id).join(','), take: Math.min(2, top.length) }, instance.id),
                ];
            };
