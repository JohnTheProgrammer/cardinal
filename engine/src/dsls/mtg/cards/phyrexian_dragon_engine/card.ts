import { addEffect, findEntity, removeEffect } from '../../../../engine/index.js';
import { GameAction } from '../../../../engine/types.js';
import { mintFromSeq } from '../../../shared.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields, choiceTemplateId } from '../../types.js';
import { booleanAnswers, enterBattlefield, expireSourceNotOnBattlefield, postChoice, registerModifier } from '../../utils.js';
import { moveEntity } from '../../writes.js';

/** Phyrexian Dragon Engine — the graveyard-activation seam's first
         *  client. Unearth {3}{R}{R} returns it from the graveyard with haste
         *  and an end-step self-exile (the dash-return shape, but to exile);
         *  entering from the graveyard (fromField provenance) offers the
         *  discard-hand-draw-three wheel. */
export const phyrexian_dragon_engine = {
            id: 'phyrexian_dragon_engine', name: 'Phyrexian Dragon Engine', types: ['artifact', 'creature'], manaCost: '3',
            text: 'Double strike\nWhen this creature enters from your graveyard, you may discard your hand. If you do, draw three cards.\nUnearth {3}{R}{R}',
            subtypes: ['Phyrexian', 'Dragon'], power: 2, toughness: 2, doubleStrike: true,
            triggers: {
                reborn: {
                    on: 'PERMANENT_ENTERED',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        if ((action.payload?.entityId as string | undefined) !== self.id) return [];
                        if (action.payload?.fromField !== 'graveyard') return [];
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller) return [];
                        return postChoice(state, choiceTemplateId('phyrexian_dragon_engine', 'wheel'), controller, {}, index);
                    },
                },
                unearth_exile: {
                    on: 'END_STEP_BEGAN',
                    dynamicOnly: true,
                    handle: (state, self, _action, _index) => {
                        const row = (state.effects ?? []).find(e => e.key === 'unearth_exile' && e.sourceInstanceId === self.id);
                        if (!row) return [];
                        const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id);
                        return [
                            removeEffect({ instanceId: row.instanceId }),
                            ...(loc && loc.fieldName === 'battlefield'
                                ? [moveEntity({ entityId: self.id, toField: 'exile', toPlayerId: ((self as MtgCardInstance).owner as string | undefined) ?? loc.playerId! })]
                                : []),
                        ];
                    },
                },
            },
            choices: {
                wheel: {
                    name: 'Phyrexian Dragon Engine: discard your hand, then draw three?',
                    validateAnswer: (_s, _c, answer) =>
                        typeof (answer as { go?: unknown })?.go === 'boolean' ? true : 'Answer must be { go: boolean }.',
                    enumerateAnswers: booleanAnswers('go'),
                    resolveChoice: (state, _choice, answer, chooserId) => {
                        if (!(answer as { go: boolean }).go) return [];
                        return [
                            ...(state.fields.hand[chooserId] || []).map(c => ({ type: 'DISCARD_CARD', payload: { playerId: chooserId, cardId: c.id } } as GameAction)),
                            { type: 'DRAW_CARD', payload: { playerId: chooserId, count: 3 } },
                        ];
                    },
                },
            },
            abilities: {
                unearth: {
                    name: 'Unearth {3}{R}{R}', manaCost: '3RR', activateFromGraveyard: true,
                    resolveEffect: (state, instance, controllerId, _t) => {
                        const src = instance.counters!.source as string;
                        const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, src);
                        if (!loc || loc.fieldName !== 'graveyard') return [];
                        const card = loc.entity as MtgCardInstance;
                        const { base: seq, bump } = mintFromSeq(state);
                        return [
                            ...enterBattlefield(state, card, controllerId),
                            ...registerModifier(state, { key: 'unearth_haste', sourceTemplateId: 'phyrexian_dragon_engine', sourceInstanceId: src, targetId: src }),
                            bump,
                            addEffect({ effect: {
                                instanceId: `unearth_exile_${src}_${seq}`,
                                sourceInstanceId: src, sourceTemplateId: 'phyrexian_dragon_engine',
                                kind: 'trigger', key: 'unearth_exile', order: 0,
                            } }),
                        ];
                    },
                },
            },
            modifiers: {
                unearth_haste: { grantKeywords: ['haste'] },
            },
        } satisfies MtgCardDef;
