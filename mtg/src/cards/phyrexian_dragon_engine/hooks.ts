/** Bespoke hooks for phyrexian_dragon_engine — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { addEffect, findEntity, removeEffect } from '@cardinal/engine/engine/index.js';
import { GameAction } from '@cardinal/engine/engine/types.js';
import { mintFromSeq } from '@cardinal/engine/dsls/shared.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields, choiceTemplateId } from '../../types.js';
import { booleanAnswers, enterBattlefield, expireSourceNotOnBattlefield, postChoice, registerModifier } from '../../utils.js';
import { moveEntity } from '../../writes.js';

export const triggers: NonNullable<MtgCardDef['triggers']> = {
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
            };

export const choices: NonNullable<MtgCardDef['choices']> = {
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
            };

export const abilities: NonNullable<MtgCardDef['abilities']> = {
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
            };
