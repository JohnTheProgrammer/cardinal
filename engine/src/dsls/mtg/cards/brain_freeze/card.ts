import { MtgCardDef } from '../../types.js';
import { moveEntity } from '../../writes.js';

export const brain_freeze = {
            id: 'brain_freeze', name: 'Brain Freeze', types: ['instant'], manaCost: '1U',
            text: 'Target player mills three cards. Storm (When you cast this spell, copy it for each spell cast before it this turn. You may choose new targets for the copies.)',
            storm: true,
            validateTargets: (state, targets) =>
                targets.length === 1 && state.players.includes(targets[0]!)
                    ? true : 'Requires one target player.',
            resolveEffect: (state, _i, _c, targets) =>
                (state.fields.deck[targets[0]!] || []).slice(0, 3).map(c =>
                    moveEntity({ entityId: c.id, toField: 'graveyard', toPlayerId: targets[0]! })),
        } satisfies MtgCardDef;
