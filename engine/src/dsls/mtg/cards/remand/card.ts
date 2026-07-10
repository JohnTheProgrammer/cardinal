import { MtgCardDef } from '../../types.js';
import { targetStackSpell } from '../../utils.js';

export const remand = {
            id: 'remand', name: 'Remand', types: ['instant'], manaCost: '1U',
            text: "Counter target spell. If that spell is countered this way, put it into its owner's hand instead of into that player's graveyard. Draw a card.",
            validateTargets: targetStackSpell(),
            resolveEffect: (_s, _i, controllerId, targets) => [
                { type: 'SPELL_COUNTERED', payload: { targetId: targets[0]!, toZone: 'hand' } },
                { type: 'DRAW_CARD', payload: { playerId: controllerId } },
            ],
        } satisfies MtgCardDef;
