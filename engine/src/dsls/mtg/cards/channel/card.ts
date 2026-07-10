import { addEffect } from '../../../../engine/index.js';
import { mintFromSeq } from '../../../shared.js';
import { MtgCardDef } from '../../types.js';

export const channel = {
            id: 'channel', name: 'Channel', types: ['sorcery'], manaCost: 'GG',
            text: 'Until end of turn, any time you could activate a mana ability, you may pay 1 life. If you do, add {C}.',
            colors: ['G'],
            resolveEffect: (state, instance, controllerId, _targets) => {
                const { base: seq, bump } = mintFromSeq(state);
                return [bump, addEffect({ effect: {
                    instanceId: `channel_${controllerId}_${seq}`,
                    sourceInstanceId: instance.id, sourceTemplateId: 'channel',
                    kind: 'permission', key: 'channel', order: 0,
                    targetId: controllerId, counters: { untilEndOfTurn: true },
                } })];
            },
        } satisfies MtgCardDef;
