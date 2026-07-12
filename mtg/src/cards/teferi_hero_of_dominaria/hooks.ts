/** Bespoke hooks for teferi_hero_of_dominaria — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { addEffect, findEntity, getCardBehavior, modifyEntityCounter, removeEffect } from '@cardinal/engine/engine/index.js';
import { mintFromSeq } from '@cardinal/engine/dsls/shared.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields, choiceTemplateId } from '../../types.js';
import { enumerateIdSubsets, mintEmblem, postChoice } from '../../utils.js';
import { moveEntity } from '../../writes.js';

export const abilities: NonNullable<MtgCardDef['abilities']> = {
                foresee: {
                    name: 'Teferi +1: draw; untap up to two lands at the next end step', loyaltyCost: 1,
                    resolveEffect: (state, instance, controllerId, _targets) => {
                        const { base: seq, bump } = mintFromSeq(state);
                        return [
                            { type: 'DRAW_CARD', payload: { playerId: controllerId } },
                            bump,
                            addEffect({ effect: {
                                instanceId: `teferi_untap_${controllerId}_${seq}`,
                                sourceInstanceId: controllerId, sourceTemplateId: 'teferi_hero_of_dominaria',
                                kind: 'trigger', key: 'delayed_untap', order: 0,
                                counters: { player: controllerId },
                            } }),
                        ];
                    },
                },
                tuck: {
                    name: "Teferi −3: tuck a nonland permanent third from the top", loyaltyCost: -3,
                    validateTargets: (state, targets) => {
                        if (targets.length !== 1) return 'Requires one target nonland permanent.';
                        const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, targets[0]!);
                        if (!loc || loc.fieldName !== 'battlefield') return `'${targets[0]}' is not on the battlefield.`;
                        return !getCardBehavior(getMtgDsl(), loc.entity as MtgCardInstance).types.includes('land')
                            ? true : 'Must target a NONLAND permanent.';
                    },
                    resolveEffect: (state, _instance, _c, targets) => {
                        const t = targets[0]!;
                        const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, t);
                        if (!loc || loc.fieldName !== 'battlefield') return [];
                        const perm = loc.entity as MtgCardInstance;
                        return [moveEntity({ entityId: t, toField: 'deck', toPlayerId: (perm.owner as string | undefined) ?? loc.playerId!, index: 2 })];
                    },
                },
                chronomastery: {
                    name: 'Teferi −8: the exile emblem', loyaltyCost: -8,
                    resolveEffect: (state, _instance, controllerId, _targets) =>
                        mintEmblem(state, controllerId, 'teferi_emblem'),
                },
            };

export const triggers: NonNullable<MtgCardDef['triggers']> = {
                delayed_untap: {
                    on: 'END_STEP_BEGAN',
                    dynamicOnly: true,
                    handle: (state, self, _action, index) => {
                        const row = (state.effects ?? []).find(e => e.key === 'delayed_untap' && e.sourceInstanceId === self.id);
                        if (!row) return [];
                        const player = row.counters!.player as string;
                        const anyTapped = (state.fields.battlefield[player] || []).some(c =>
                            getCardBehavior(getMtgDsl(), c).types.includes('land') && c.counters?.tapped === true);
                        return [
                            removeEffect({ instanceId: row.instanceId }),
                            ...(anyTapped ? postChoice(state, choiceTemplateId('teferi_hero_of_dominaria', 'untap'), player, {}, index) : []),
                        ];
                    },
                },
            };

export const choices: NonNullable<MtgCardDef['choices']> = {
                untap: {
                    name: 'Teferi: untap up to two lands',
                    validateAnswer: (state, _choice, answer, chooserId) => {
                        const a = (answer as { lands?: unknown })?.lands;
                        if (!Array.isArray(a) || a.length > 2 || new Set(a).size !== a.length) {
                            return 'Answer must be { lands: [up to 2 land ids] }.';
                        }
                        for (const id of a as unknown[]) {
                            if (typeof id !== 'string') return 'Answer must be { lands: string[] }.';
                            const perm = (state.fields.battlefield[chooserId] || []).find(c => c.id === id);
                            if (!perm || !getCardBehavior(getMtgDsl(), perm).types.includes('land')) {
                                return `'${id}' is not a land you control.`;
                            }
                        }
                        return true;
                    },
                    // `{lands: [up to 2 tapped land ids]}` — an id-array the generic
                    // soup never brews (not even the empty selection); enumerate every
                    // subset of size 0..2 of the chooser's tapped lands.
                    enumerateAnswers: (state, _choice, chooserId) => {
                        const tappedLands = (state.fields.battlefield[chooserId] || [])
                            .filter(c => getCardBehavior(getMtgDsl(), c).types.includes('land') && c.counters?.tapped === true)
                            .map(c => c.id);
                        return enumerateIdSubsets(tappedLands, 0, 2).map(lands => ({ lands }));
                    },
                    resolveChoice: (_state, _choice, answer) =>
                        ((answer as { lands: string[] }).lands).map(id =>
                            modifyEntityCounter({ entityId: id, counterKey: 'tapped', operation: 'set', value: false })),
                },
            };
