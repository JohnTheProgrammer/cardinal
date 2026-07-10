import { addEffect, addModifier, findEntity, getCardBehavior, modifyEntityCounter } from '../../../../engine/index.js';
import { GameAction } from '../../../../engine/types.js';
import { mintFromSeq } from '../../../shared.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields, abilityTemplateId, choiceTemplateId, isPermanent } from '../../types.js';
import { calculatePower, enterBattlefield, expireSourceNotOnBattlefield, isCreatureNow, manaValue, mintAbilityOnStack, postChoice, stampTriggerTargets } from '../../utils.js';

export const guardian_scalelord = {
            id: 'guardian_scalelord', name: 'Guardian Scalelord', types: ['creature'], manaCost: '4W',
            text: "Backup 1. Flying. Whenever this creature attacks, return target nonland permanent card with mana value X or less from your graveyard to the battlefield, where X is this creature's power.",
            subtypes: ['Dragon'], power: 3, toughness: 4, flying: true,
            triggers: {
                backup: {
                    on: 'PERMANENT_ENTERED',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        if ((action.payload?.entityId as string | undefined) !== self.id) return [];
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)!.playerId!;
                        return postChoice(state, choiceTemplateId('guardian_scalelord', 'back'), controller, { scalelord: self.id }, index);
                    },
                },
                plunder: {
                    on: 'DECLARE_ATTACKERS',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        if (!((action.payload?.attackerIds as string[] | undefined) ?? []).includes(self.id)) return [];
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)!.playerId!;
                        const x = calculatePower(state, self as MtgCardInstance);
                        const any = (state.fields.graveyard[controller] || []).some(c => {
                            const b = getCardBehavior(getMtgDsl(), c);
                            return isPermanent(b) && !b.types.includes('land') && manaValue(b) <= x;
                        });
                        if (!any) return [];
                        return [
                            ...mintAbilityOnStack(state, abilityTemplateId('guardian_scalelord', 'plunder'), self.id, controller, [], index, { targetsPending: true, x }),
                            ...postChoice(state, choiceTemplateId('guardian_scalelord', 'raise'), controller, { x }, index),
                        ];
                    },
                },
            },
            abilities: {
                plunder: {
                    activated: false,
                    resolveEffect: (state, instance, chooserId) => {
                        const t = instance.counters?.targets as string | undefined;
                        const controller = (instance.counters?.controller as string | undefined) ?? chooserId;
                        const card = t ? (state.fields.graveyard[controller] || []).find(c => c.id === t) : undefined;
                        return card ? enterBattlefield(state, card, controller) : [];
                    },
                },
            },
            choices: {
                back: {
                    name: 'Backup 1: +1/+1 counter on target creature (another gains its abilities this turn)',
                    validateAnswer: (state, _choice, answer, chooserId) => {
                        const t = (answer as { target?: unknown })?.target;
                        if (typeof t !== 'string') return 'Answer must be { target: <creature id> }.';
                        const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, t);
                        void chooserId;
                        return loc && loc.fieldName === 'battlefield' && isCreatureNow(state, loc.entity as MtgCardInstance)
                            ? true : `'${t}' is not a creature.`;
                    },
                    resolveChoice: (state, choice, answer) => {
                        const t = (answer as { target: string }).target;
                        const self = choice.counters!.scalelord as string;
                        const actions: GameAction[] = [modifyEntityCounter({ entityId: t, counterKey: 'plus1', operation: 'add', value: 1 })];
                        if (t !== self) {
                            // "It gains the following abilities until end of
                            // turn": flying + the plunder attack trigger.
                            const { base: seq, bump } = mintFromSeq(state, 2);
                            actions.push(bump,
                                addModifier({ modifier: {
                                    instanceId: `backup_fly_${t}_${seq}`,
                                    sourceInstanceId: self, sourceTemplateId: 'guardian_scalelord',
                                    modifierKey: 'backup_fly', layer: 0, targetId: t,
                                    counters: { grantSeq: seq, untilEndOfTurn: true },
                                } }),
                                addEffect({ effect: {
                                    instanceId: `backup_plunder_${t}_${seq + 1}`,
                                    sourceInstanceId: t, sourceTemplateId: 'guardian_scalelord',
                                    kind: 'trigger', key: 'plunder', order: 0,
                                    counters: { untilEndOfTurn: true },
                                } }));
                        }
                        return actions;
                    },
                },
                raise: {
                    name: 'Guardian Scalelord: raise which nonland permanent (MV ≤ its power)?',
                    validateAnswer: (state, choice, answer, chooserId) => {
                        const t = (answer as { target?: unknown })?.target;
                        if (typeof t !== 'string') return 'Answer must be { target: <graveyard card id> }.';
                        const card = (state.fields.graveyard[chooserId] || []).find(c => c.id === t);
                        if (!card) return `'${t}' is not in your graveyard.`;
                        const b = getCardBehavior(getMtgDsl(), card);
                        if (!isPermanent(b) || b.types.includes('land')) return `'${card.name}' is not a nonland permanent card.`;
                        return manaValue(b) <= (choice.counters!.x as number) ? true : `'${card.name}' costs more than ${choice.counters!.x}.`;
                    },
                    resolveChoice: (state, _choice, answer) =>
                        stampTriggerTargets(state, abilityTemplateId('guardian_scalelord', 'plunder'), [(answer as { target: string }).target]),
                },
            },
            modifiers: {
                backup_fly: { grantKeywords: ['flying'] },
            },
        } satisfies MtgCardDef;
