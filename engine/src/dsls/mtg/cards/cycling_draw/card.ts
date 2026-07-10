import { MtgCardDef } from '../../types.js';

/** The generic cycling draw — a system ability template (authored
         *  directly, like cleanup_discard), minted by CYCLE_CARD. */
export const cycling_draw = {
            id: 'cycling_draw', name: 'Cycling — draw a card', types: ['ability'], text: 'Draw a card.',
            resolveEffect: (_state, _instance, controllerId) => [
                { type: 'DRAW_CARD', payload: { playerId: controllerId } },
            ],
        } satisfies MtgCardDef;
