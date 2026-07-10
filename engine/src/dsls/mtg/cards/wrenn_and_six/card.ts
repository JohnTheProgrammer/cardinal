import { addEffect, getCardBehavior } from '../../../../engine/index.js';
import { mintFromSeq } from '../../../shared.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef } from '../../types.js';
import { targetCreatureOrPlayer } from '../../utils.js';
import { moveEntity } from '../../writes.js';

export const wrenn_and_six = {
            id: 'wrenn_and_six', name: 'Wrenn and Six', types: ['planeswalker'], manaCost: 'RG',
            text: '+1: Return up to one target land card from your graveyard to your hand. −1: 1 damage to any target. −7: retrace emblem.',
            supertypes: ['Legendary'], subtypes: ['Wrenn'], loyalty: 3,
            abilities: {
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
            },
        } satisfies MtgCardDef;
