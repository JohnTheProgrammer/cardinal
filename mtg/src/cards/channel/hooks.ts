/** Bespoke hooks for channel — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { addEffect } from '@cardinal/engine/engine/index.js';
import { mintFromSeq } from '@cardinal/engine/dsls/shared.js';
import { MtgCardDef } from '../../types.js';

export const resolveEffect: NonNullable<MtgCardDef['resolveEffect']> = (state, instance, controllerId, _targets) => {
                const { base: seq, bump } = mintFromSeq(state);
                return [bump, addEffect({ effect: {
                    instanceId: `channel_${controllerId}_${seq}`,
                    sourceInstanceId: instance.id, sourceTemplateId: 'channel',
                    kind: 'permission', key: 'channel', order: 0,
                    targetId: controllerId, counters: { untilEndOfTurn: true },
                } })];
            };
