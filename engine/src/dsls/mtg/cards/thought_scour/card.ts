import { MtgCardDef } from '../../types.js';
import { moveEntity } from '../../writes.js';

export const thought_scour = {
            id: 'thought_scour', name: 'Thought Scour', types: ['instant'], manaCost: 'U',
            text: 'Target player mills two cards. Draw a card.',
            validateTargets: (state, targets) =>
                targets.length === 1 && state.players.includes(targets[0]!) ? true : 'Requires one target player.',
            resolveEffect: (state, instance, controllerId, targets) => [
                ...(state.fields.deck[targets[0]!] || []).slice(0, 2).map(c =>
                    moveEntity({ entityId: c.id, toField: 'graveyard', toPlayerId: targets[0]! })),
                { type: 'DRAW_CARD', payload: { playerId: controllerId } },
            ],
        } satisfies MtgCardDef;
