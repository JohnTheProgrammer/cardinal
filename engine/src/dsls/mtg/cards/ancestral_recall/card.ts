import { MtgCardDef } from '../../types.js';

export const ancestral_recall = {
            id: 'ancestral_recall', name: 'Ancestral Recall', types: ['instant'], manaCost: 'U',
            text: 'Target player draws three cards.',
            validateTargets: (state, targets) =>
                targets.length === 1 && state.players.includes(targets[0]!) ? true : 'Requires one target player.',
            resolveEffect: (_s, _i, _c, targets) => [{ type: 'DRAW_CARD', payload: { playerId: targets[0]!, count: 3 } }],
        } satisfies MtgCardDef;
