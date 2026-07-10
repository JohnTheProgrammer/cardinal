import { addEffect } from '../../../../engine/index.js';
import { mintFromSeq } from '../../../shared.js';
import { MtgCardDef } from '../../types.js';

export const yawgmoths_will = {
            id: 'yawgmoths_will', name: "Yawgmoth's Will", types: ['sorcery'], manaCost: '2B',
            text: 'Until end of turn, you may play lands and cast spells from your graveyard. If a card would be put into your graveyard from anywhere this turn, exile that card instead.',
            resolveEffect: (state, instance, controllerId, _targets) => {
                const { base: seq, bump } = mintFromSeq(state, 2);
                return [bump,
                    // Player-anchored rows (alwaysLiveAnchors keeps them from
                    // the liveness sweep; cleanup expires them by the
                    // untilEndOfTurn stamp).
                    addEffect({ effect: {
                        instanceId: `yawg_permission_${controllerId}_${seq}`,
                        sourceInstanceId: instance.id, sourceTemplateId: 'yawgmoths_will',
                        kind: 'permission', key: 'cast_from_graveyard', order: 0,
                        targetId: controllerId, counters: { untilEndOfTurn: true },
                    } }),
                    addEffect({ effect: {
                        instanceId: `yawg_exile_${controllerId}_${seq + 1}`,
                        sourceInstanceId: instance.id, sourceTemplateId: 'yawgmoths_will',
                        kind: 'replacement', key: 'gy_to_exile', order: 0,
                        targetId: controllerId, counters: { untilEndOfTurn: true },
                    } }),
                ];
            },
        } satisfies MtgCardDef;
