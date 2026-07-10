import { revealEntity } from '../../../../engine/index.js';
import { MtgCardDef } from '../../types.js';
import { postChoice } from '../../utils.js';

export const stock_up = {
            id: 'stock_up', name: 'Stock Up', types: ['sorcery'], manaCost: '2U',
            text: 'Look at the top five cards of your library. Put two of them into your hand and the rest on the bottom of your library in any order.',
            resolveEffect: (state, instance, controllerId, _targets) => {
                const top = (state.fields.deck[controllerId] || []).slice(0, 5);
                if (top.length === 0) return [];
                return [
                    revealEntity({ field: 'deck', fieldPlayerId: controllerId, index: 0, amount: top.length, toPlayers: [controllerId] }),
                    ...postChoice(state, 'dig_hand_bottom', controllerId, { ids: top.map(c => c.id).join(','), take: Math.min(2, top.length) }, instance.id),
                ];
            },
        } satisfies MtgCardDef;
