/** Bespoke hooks for okoye_mighty_and_adored — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { addEffect, findEntity, modifyEntityCounter } from '@cardinal/engine/engine/index.js';
import { mintFromSeq } from '@cardinal/engine/dsls/shared.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields, abilityTemplateId, choiceTemplateId } from '../../types.js';
import { becomeMonarch, expireSourceNotOnBattlefield, isCreatureNow, mintAbilityOnStack, postChoice, registerModifier, stampTriggerTargets } from '../../utils.js';

export const triggers: NonNullable<MtgCardDef['triggers']> = {
                coronation: {
                    on: 'PERMANENT_ENTERED',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, _index) => {
                        if ((action.payload?.entityId as string | undefined) !== self.id) return [];
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        return controller ? becomeMonarch(state, controller) : [];
                    },
                },
                rally: {
                    on: 'COMBAT_BEGAN',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller || action.payload?.playerId !== controller) return [];
                        if (!state.players.some(p => (state.fields.battlefield[p] || []).some(c => isCreatureNow(state, c)))) return [];
                        return [
                            ...mintAbilityOnStack(state, abilityTemplateId('okoye_mighty_and_adored', 'inspire'), self.id, controller, [], index, { targetsPending: true }),
                            ...postChoice(state, choiceTemplateId('okoye_mighty_and_adored', 'aim'), controller, {}, index),
                        ];
                    },
                },
                valor: {
                    on: 'DECLARE_ATTACKERS',
                    dynamicOnly: true,
                    handle: (state, self, action, _index) => {
                        const row = (state.effects ?? []).find(e => e.key === 'valor' && e.sourceInstanceId === self.id);
                        if (!row) return [];
                        const creature = row.counters!.creature as string;
                        if (!((action.payload?.attackerIds as string[] | undefined) ?? []).includes(creature)) return [];
                        const defender = state.players.find(p => p !== action.playerId);
                        if (!defender || state.counters.monarch !== defender) return [];
                        return registerModifier(state, { key: 'valorous', sourceTemplateId: 'okoye_mighty_and_adored', sourceInstanceId: creature, targetId: creature });
                    },
                },
            };

export const choices: NonNullable<MtgCardDef['choices']> = {
                aim: {
                    targeted: true,
                    name: 'Okoye: +1/+1 counter on which creature?',
                    validateAnswer: (state, _choice, answer) => {
                        const t = (answer as { target?: unknown })?.target;
                        if (typeof t !== 'string') return 'Answer must be { target: <creature id> }.';
                        const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, t);
                        return loc && loc.fieldName === 'battlefield' && isCreatureNow(state, loc.entity as MtgCardInstance)
                            ? true : `'${t}' is not a creature on the battlefield.`;
                    },
                    resolveChoice: (state, _choice, answer) =>
                        stampTriggerTargets(state, abilityTemplateId('okoye_mighty_and_adored', 'inspire'), [(answer as { target: string }).target]),
                },
            };

export const abilities: NonNullable<MtgCardDef['abilities']> = {
                inspire: {
                    activated: false,
                    resolveEffect: (state, instance) => {
                        const t = instance.counters?.targets as string | undefined;
                        if (!t) return [];
                        const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, t);
                        if (!loc || loc.fieldName !== 'battlefield') return [];
                        const { base: seq, bump } = mintFromSeq(state);
                        const anchor = instance.counters?.source as string;
                        void anchor;
                        return [
                            modifyEntityCounter({ entityId: t, counterKey: 'plus1', operation: 'add', value: 1 }),
                            bump,
                            // The delayed "attacks the monarch this turn" watcher,
                            // anchored to the stamped creature (dynamicOnly).
                            addEffect({ effect: {
                                instanceId: `okoye_valor_${t}_${seq}`,
                                sourceInstanceId: t, sourceTemplateId: 'okoye_mighty_and_adored',
                                kind: 'trigger', key: 'valor', order: 0,
                                counters: { creature: t, untilEndOfTurn: true },
                            } }),
                        ];
                    },
                },
            };
