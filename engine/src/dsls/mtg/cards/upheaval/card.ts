import { MtgCardDef } from '../../types.js';
import { moveEntity } from '../../writes.js';

export const upheaval = {
            id: 'upheaval', name: 'Upheaval', types: ['sorcery'], manaCost: '4UU',
            text: 'Return all permanents to their owners\' hands.',
            resolveEffect: (state) => state.players.flatMap(pid =>
                (state.fields.battlefield[pid] || []).map(c =>
                    moveEntity({ entityId: c.id, toField: 'hand', toPlayerId: (c.owner as string | undefined) ?? pid }))),
        } satisfies MtgCardDef;
