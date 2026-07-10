import { findEntity, getCardBehavior } from '../../../../engine/index.js';
import { GameAction } from '../../../../engine/types.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields, abilityTemplateId, choiceTemplateId } from '../../types.js';
import { canForceSacrifice, enterBattlefield, enumerateIdCombinations, expireSourceNotOnBattlefield, isCreatureNow, mintAbilityOnStack, postChoice, registerModifier, stampTriggerTargets } from '../../utils.js';

/** Portal to Phyrexia — ETB: each opponent picks three of their own
         *  creatures to sacrifice (one choice, a list answer); upkeep
         *  reanimation under YOUR control with a permanent layer-4 Phyrexian
         *  subtype rider. */
export const portal_to_phyrexia = {
            id: 'portal_to_phyrexia', name: 'Portal to Phyrexia', types: ['artifact'], manaCost: '9',
            text: 'When this artifact enters, each opponent sacrifices three creatures of their choice.\nAt the beginning of your upkeep, put target creature card from a graveyard onto the battlefield under your control. It\'s a Phyrexian in addition to its other types.',
            triggers: {
                compleation: {
                    on: 'PERMANENT_ENTERED',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        if ((action.payload?.entityId as string | undefined) !== self.id) return [];
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller) return [];
                        const out: GameAction[] = [];
                        for (const opp of state.players.filter(p => p !== controller)) {
                            const creatures = (state.fields.battlefield[opp] || []).filter(c => isCreatureNow(state, c)).length;
                            // A Tamiyo-shielded opponent can't be forced to sacrifice.
                            if (creatures > 0 && canForceSacrifice(state, opp, controller)) {
                                out.push(...postChoice(state, choiceTemplateId('portal_to_phyrexia', 'toll'), opp, { n: Math.min(3, creatures) }, `${index}_${opp}`));
                            }
                        }
                        return out;
                    },
                },
                harvest: {
                    on: 'UPKEEP_BEGAN',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller || action.payload?.playerId !== controller) return [];
                        const anyDead = state.players.some(p =>
                            (state.fields.graveyard[p] || []).some(c => getCardBehavior(getMtgDsl(), c).types.includes('creature')));
                        if (!anyDead) return [];
                        return [
                            ...mintAbilityOnStack(state, abilityTemplateId('portal_to_phyrexia', 'reanimate'), self.id, controller, [], index, { targetsPending: true }),
                            ...postChoice(state, choiceTemplateId('portal_to_phyrexia', 'pick'), controller, {}, index),
                        ];
                    },
                },
            },
            choices: {
                toll: {
                    name: 'Portal to Phyrexia: sacrifice three creatures of your choice',
                    validateAnswer: (state, choice, answer, chooserId) => {
                        const a = (answer as { sacrifice?: unknown })?.sacrifice;
                        const n = choice.counters!.n as number;
                        if (!Array.isArray(a) || a.length !== n || new Set(a).size !== a.length) {
                            return `Answer must be { sacrifice: [${n} distinct creature id(s)] }.`;
                        }
                        for (const id of a as string[]) {
                            const perm = (state.fields.battlefield[chooserId] || []).find(c => c.id === id);
                            if (!perm || !isCreatureNow(state, perm)) return `'${id}' is not a creature you control.`;
                        }
                        return true;
                    },
                    // `{sacrifice: [n distinct creature ids]}` — an id-array the generic
                    // soup never brews; enumerate C(own creatures, n).
                    enumerateAnswers: (state, choice, chooserId) => {
                        const n = choice.counters!.n as number;
                        const creatures = (state.fields.battlefield[chooserId] || [])
                            .filter(c => isCreatureNow(state, c)).map(c => c.id);
                        return enumerateIdCombinations(creatures, n).map(sacrifice => ({ sacrifice }));
                    },
                    resolveChoice: (_state, _choice, answer, chooserId) =>
                        ((answer as { sacrifice: string[] }).sacrifice).map(id => (
                            { type: 'CREATURE_DIED', payload: { entityId: id, toZone: 'graveyard', controllerId: chooserId, permanentType: 'creature' } } as GameAction
                        )),
                },
                pick: {
                    name: 'Portal to Phyrexia: reanimate which creature card?',
                    validateAnswer: (state, _choice, answer) => {
                        const t = (answer as { target?: unknown })?.target;
                        if (typeof t !== 'string') return 'Answer must be { target: <graveyard creature card id> }.';
                        for (const p of state.players) {
                            const card = (state.fields.graveyard[p] || []).find(c => c.id === t);
                            if (card) {
                                return getCardBehavior(getMtgDsl(), card).types.includes('creature')
                                    ? true : `'${card.name}' is not a creature card.`;
                            }
                        }
                        return `'${t}' is not in a graveyard.`;
                    },
                    resolveChoice: (state, _choice, answer) =>
                        stampTriggerTargets(state, abilityTemplateId('portal_to_phyrexia', 'reanimate'), [(answer as { target: string }).target]),
                },
            },
            abilities: {
                reanimate: {
                    activated: false,
                    resolveEffect: (state, instance, controllerId) => {
                        const t = instance.counters?.targets as string | undefined;
                        if (!t) return [];
                        const controller = (instance.counters?.controller as string | undefined) ?? controllerId;
                        for (const p of state.players) {
                            const card = (state.fields.graveyard[p] || []).find(c => c.id === t);
                            if (card) {
                                return [
                                    ...enterBattlefield(state, card, controller),
                                    ...registerModifier(state, { key: 'compleated', sourceTemplateId: 'portal_to_phyrexia', sourceInstanceId: t, targetId: t }),
                                ];
                            }
                        }
                        return [];
                    },
                },
            },
            modifiers: {
                compleated: { modifySubtypes: (subtypes: string[]) => subtypes.includes('Phyrexian') ? subtypes : ['Phyrexian', ...subtypes] },
            },
        } satisfies MtgCardDef;
