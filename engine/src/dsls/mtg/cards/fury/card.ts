import { findEntity, modifyEntityCounter } from '../../../../engine/index.js';
import { GameAction } from '../../../../engine/types.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields, abilityTemplateId, choiceTemplateId } from '../../types.js';
import { chosenMethod, currentTypes, expireSourceNotOnBattlefield, isCreatureNow, mintAbilityOnStack, postChoice, stampTriggerTargets } from '../../utils.js';

export const fury = {
            id: 'fury', name: 'Fury', types: ['creature'], manaCost: '3RR',
            text: 'Double strike. When this creature enters, it deals 4 damage divided as you choose among any number of target creatures and/or planeswalkers. Evoke—Exile a red card from your hand.',
            subtypes: ['Elemental', 'Incarnation'], power: 3, toughness: 3, doubleStrike: true,
            alternateCosts: {
                evoke: { name: 'Evoke — exile a red card from your hand', cost: { exileFromHand: { colors: ['R'], count: 1 } } },
            },
            triggers: {
                rampage: {
                    on: 'PERMANENT_ENTERED',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        if ((action.payload?.entityId as string | undefined) !== self.id) return [];
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)!.playerId!;
                        const anyTarget = state.players.some(p =>
                            (state.fields.battlefield[p] || []).some(c =>
                                isCreatureNow(state, c) || currentTypes(state, c).includes('planeswalker')));
                        if (!anyTarget) return [];
                        return [
                            ...mintAbilityOnStack(state, abilityTemplateId('fury', 'rampage'), self.id, controller, [], index, { targetsPending: true }),
                            ...postChoice(state, choiceTemplateId('fury', 'divide'), controller, {}, index),
                        ];
                    },
                },
                evoke_doom: {
                    on: 'PERMANENT_ENTERED',
                    label: 'sacrifice this creature',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, _index) => {
                        if ((action.payload?.entityId as string | undefined) !== self.id) return [];
                        if (chosenMethod(self as MtgCardInstance) !== 'evoke') return [];
                        const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)!;
                        return [{ type: 'CREATURE_DIED', payload: { entityId: self.id, toZone: 'graveyard', controllerId: loc.playerId!, permanentType: 'creature' } }];
                    },
                },
            },
            abilities: {
                rampage: {
                    activated: false,
                    resolveEffect: (state, instance) => {
                        const division = instance.counters?.division
                            ? JSON.parse(instance.counters.division as string) as Record<string, number> : {};
                        return Object.entries(division).flatMap(([t, amount]) => {
                            const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, t);
                            if (!loc || loc.fieldName !== 'battlefield') return [];
                            return [{ type: 'DAMAGE_TARGET', payload: { targetId: t, amount, sourceId: instance.counters?.source } } as GameAction];
                        });
                    },
                },
            },
            choices: {
                divide: {
                    name: 'Fury: divide 4 damage among target creatures and/or planeswalkers',
                    // The answer is a nested `{division: {targetId: amount}}` map summing
                    // to 4 — a shape the generic choice-answer soup never brews, so
                    // without this hook the enumeration surfaced ZERO legal SUBMIT_CHOICE
                    // answers and a seat-only client hard-stalled on Fury's ETB damage-
                    // division. Enumerate a representative set: put all 4 on each single
                    // legal target (creature / planeswalker on the battlefield). Every
                    // candidate a single-target allocation validateAnswer accepts; the
                    // client composes multi-way splits and validateAnswer stays the
                    // authority (the divide-4-among-any-number space is combinatorial).
                    enumerateAnswers: (state, _choice, _chooserId) => {
                        const out: unknown[] = [];
                        for (const p of state.players) {
                            for (const c of state.fields.battlefield[p] || []) {
                                if (isCreatureNow(state, c) || currentTypes(state, c).includes('planeswalker')) {
                                    out.push({ division: { [c.id]: 4 } });
                                }
                            }
                        }
                        return out;
                    },
                    validateAnswer: (state, _choice, answer, _chooserId) => {
                        const div = (answer as { division?: unknown })?.division;
                        if (typeof div !== 'object' || div === null || Array.isArray(div)) {
                            return 'Answer must be { division: { targetId: amount } } summing to 4.';
                        }
                        let sum = 0;
                        for (const [t, v] of Object.entries(div as Record<string, unknown>)) {
                            if (typeof v !== 'number' || !Number.isInteger(v) || v < 1) return 'each amount must be an integer ≥ 1.';
                            const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, t);
                            if (!loc || loc.fieldName !== 'battlefield') return `'${t}' is not on the battlefield.`;
                            const inst = loc.entity as MtgCardInstance;
                            if (!isCreatureNow(state, inst) && !currentTypes(state, inst).includes('planeswalker')) {
                                return `'${inst.name}' is not a creature or planeswalker.`;
                            }
                            sum += v;
                        }
                        return sum === 4 ? true : `division must sum to 4 (got ${sum}).`;
                    },
                    resolveChoice: (state, _choice, answer) => {
                        const div = (answer as { division: Record<string, number> }).division;
                        const pending = state.fields.stack.find(c => c.entityId === abilityTemplateId('fury', 'rampage') && c.counters?.targetsPending === true);
                        if (!pending) return [];
                        return [
                            modifyEntityCounter({ entityId: pending.id, counterKey: 'division', operation: 'set', value: JSON.stringify(div) }),
                            ...stampTriggerTargets(state, abilityTemplateId('fury', 'rampage'), Object.keys(div)),
                        ];
                    },
                },
            },
        } satisfies MtgCardDef;
