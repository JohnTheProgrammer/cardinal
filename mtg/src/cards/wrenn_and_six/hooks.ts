/** Bespoke hooks for wrenn_and_six — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { addEffect, getCardBehavior } from '@cardinal/engine/engine/index.js';
import { mintFromSeq } from '@cardinal/engine/dsls/shared.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef } from '../../types.js';
import { targetCreatureOrPlayer } from '../../utils.js';
import { moveEntity } from '../../writes.js';

export const abilities: NonNullable<MtgCardDef['abilities']> = {
                reclaim: {
                    name: 'Wrenn +1: a land back from the yard', loyaltyCost: 1,
                    validateTargets: (state, targets, casterId) => {
                        if (targets.length === 0) return true;
                        const card = targets.length === 1 ? (state.fields.graveyard[casterId] || []).find(c => c.id === targets[0]) : undefined;
                        return card && getCardBehavior(getMtgDsl(), card).types.includes('land')
                            ? true : 'Up to one target land card in your graveyard.';
                    },
                    resolveEffect: (state, instance, controllerId, targets) => {
                        if (!targets[0]) return [];
                        const card = (state.fields.graveyard[controllerId] || []).find(c => c.id === targets[0]);
                        return card ? [moveEntity({ entityId: card.id, toField: 'hand', toPlayerId: controllerId })] : [];
                    },
                },
                zap: {
                    name: 'Wrenn −1: 1 damage', loyaltyCost: -1,
                    validateTargets: targetCreatureOrPlayer,
                    resolveEffect: (_state, instance, _c, targets) => [
                        { type: 'DAMAGE_TARGET', payload: { targetId: targets[0]!, amount: 1, sourceId: instance.counters?.source } },
                    ],
                },
                seasons: {
                    name: 'Wrenn −7: the retrace emblem', loyaltyCost: -7,
                    resolveEffect: (state, instance, controllerId, _targets) => {
                        const { base: seq, bump } = mintFromSeq(state);
                        // The emblem is a PLAYER-ANCHORED permission row —
                        // permanent (no expiry), sweep-proof via
                        // alwaysLiveAnchors: emblems realized as rows.
                        return [bump, addEffect({ effect: {
                            instanceId: `retrace_${controllerId}_${seq}`,
                            sourceInstanceId: instance.counters!.source as string,
                            sourceTemplateId: 'wrenn_and_six',
                            kind: 'permission', key: 'retrace', order: 0,
                            targetId: controllerId,
                        } })];
                    },
                },
            };
