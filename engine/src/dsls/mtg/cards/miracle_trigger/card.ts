import { MtgCardDef } from '../../types.js';
import { postChoice } from '../../utils.js';

export const miracle_trigger = {
            id: 'miracle_trigger', name: 'Miracle', types: ['ability'], text: 'You may cast this card for its miracle cost.',
            resolveEffect: (state, instance, controllerId) => {
                const sourceId = instance.counters?.source as string;
                if (!sourceId) return [];
                const handCard = (state.fields.hand[controllerId] || []).find(c => c.id === sourceId);
                if (!handCard) return []; // Must still be in hand
                return postChoice(state, 'miracle_cast', controllerId, { source: sourceId }, sourceId);
            },
        } satisfies MtgCardDef;
