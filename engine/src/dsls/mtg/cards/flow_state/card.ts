import { getCardBehavior, revealEntity } from '../../../../engine/index.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef } from '../../types.js';
import { postChoice } from '../../utils.js';

export const flow_state = {
            id: 'flow_state', name: 'Flow State', types: ['sorcery'], manaCost: '1U',
            text: 'Look at the top three cards of your library. Put one of them into your hand and the rest on the bottom of your library in any order. If there is an instant card and a sorcery card in your graveyard, instead put two of them into your hand and the rest on the bottom of your library in any order.',
            resolveEffect: (state, instance, controllerId, _targets) => {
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
            },
        } satisfies MtgCardDef;
