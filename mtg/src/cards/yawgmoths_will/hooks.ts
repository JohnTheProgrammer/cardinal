/** Bespoke hooks for yawgmoths_will — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { addEffect } from '@cardinal/engine/engine/index.js';
import { mintFromSeq } from '@cardinal/engine/dsls/shared.js';
import { MtgCardDef } from '../../types.js';

export const resolveEffect: NonNullable<MtgCardDef['resolveEffect']> = (state, instance, controllerId, _targets) => {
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
            };
