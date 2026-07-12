/** Bespoke hooks for flow_state — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { getCardBehavior, revealEntity } from '@cardinal/engine/engine/index.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef } from '../../types.js';
import { postChoice } from '../../utils.js';

export const resolveEffect: NonNullable<MtgCardDef['resolveEffect']> = (state, instance, controllerId, _targets) => {
                const top = (state.fields.deck[controllerId] || []).slice(0, 3);
                if (top.length === 0) return [];
                const gy = state.fields.graveyard[controllerId] || [];
                const hasInstant = gy.some(c => getCardBehavior(getMtgDsl(), c).types.includes('instant'));
                const hasSorcery = gy.some(c => getCardBehavior(getMtgDsl(), c).types.includes('sorcery'));
                const take = Math.min(hasInstant && hasSorcery ? 2 : 1, top.length);
                return [
                    revealEntity({ field: 'deck', fieldPlayerId: controllerId, index: 0, amount: top.length, toPlayers: [controllerId] }),
                    ...postChoice(state, 'dig_hand_bottom', controllerId, { ids: top.map(c => c.id).join(','), take }, instance.id),
                ];
            };
