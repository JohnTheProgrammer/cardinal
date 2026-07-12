import { findEntity, modifyEntityCounter } from '../../../../engine/index.js';
import { GameAction } from '../../../../engine/types.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields, abilityTemplateId, choiceTemplateId } from '../../types.js';
import { anyTargetAnswer, calculatePower, currentSubtypes, expireSourceNotOnBattlefield, hasKeyword, isCreatureNow, mintAbilityOnStack, mintCreatureTokens, postChoice, stampTriggerTargets } from '../../utils.js';

export const minsc_and_boo = {
            id: 'minsc_and_boo', name: 'Minsc & Boo, Timeless Heroes', types: ['planeswalker'], manaCost: '2RG',
            text: 'On entry and at your upkeep: you may create Boo (legendary 1/1 trample haste). +1: three +1/+1 counters on a trampler/hasty creature. −2: sacrifice a creature — X damage where X is its power; Hamster: draw X.',
            supertypes: ['Legendary'], subtypes: ['Minsc'], loyalty: 3,
            triggers: {
                hamster_time: {
                    on: ['PERMANENT_ENTERED', 'UPKEEP_BEGAN'],
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller) return [];
                        if (action.type === 'PERMANENT_ENTERED' && (action.payload?.entityId as string | undefined) !== self.id) return [];
                        if (action.type === 'UPKEEP_BEGAN' && action.payload?.playerId !== controller) return [];
                        // "You MAY create Boo."
                        return postChoice(state, choiceTemplateId('minsc_and_boo', 'summon_boo'), controller, {}, index);
                    },
                },
            },
            abilities: {
                go_for_eyes: {
                    name: 'Minsc +1: three counters on a trampler or hasty creature', loyaltyCost: 1,
                    validateTargets: (state, targets) => {
                        if (targets.length === 0) return true;
                        const loc = targets.length === 1 ? findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, targets[0]!) : null;
                        if (!loc || loc.fieldName !== 'battlefield' || !isCreatureNow(state, loc.entity as MtgCardInstance)) return 'Up to one target creature with trample or haste.';
                        const c = loc.entity as MtgCardInstance;
                        return hasKeyword(state, c, 'trample') || hasKeyword(state, c, 'haste')
                            ? true : `'${c.name}' has neither trample nor haste.`;
                    },
                    resolveEffect: (state, _i, _c, targets) =>
                        targets[0] && findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, targets[0])
                            ? [modifyEntityCounter({ entityId: targets[0], counterKey: 'plus1', operation: 'add', value: 3 })]
                            : [],
                },
                favored_snack: {
                    name: 'Minsc −2: throw a creature (Hamster: draw its power)', loyaltyCost: -2,
                    resolveEffect: (state, instance, controllerId, _targets) =>
                        (state.fields.battlefield[controllerId] || []).some(c => isCreatureNow(state, c))
                            ? postChoice(state, choiceTemplateId('minsc_and_boo', 'throw'), controllerId, {}, instance.id)
                            : [],
                },
                hurl: {
                    activated: false,
                    resolveEffect: (state, instance, chooserId) => {
                        const t = instance.counters?.targets as string | undefined;
                        const x = instance.counters?.x as number;
                        if (!t || x <= 0) return [];
                        const controller = (instance.counters?.controller as string | undefined) ?? chooserId;
                        if (!anyTargetAnswer(state, t)) return [];
                        return [
                            { type: 'DAMAGE_TARGET', payload: { targetId: t, amount: x, sourceId: instance.counters?.source } },
                            ...(instance.counters?.hamster === true
                                ? [{ type: 'DRAW_CARD', payload: { playerId: controller, ...(x > 1 ? { count: x } : {}) } } as GameAction]
                                : []),
                        ];
                    },
                },
            },
            choices: {
                summon_boo: {
                    name: 'Minsc: create Boo? (or decline)',
                    validateAnswer: (_state, _choice, answer) =>
                        typeof (answer as { create?: unknown })?.create === 'boolean'
                            ? true : 'Answer must be { create: boolean }.',
                    resolveChoice: (state, _choice, answer, chooserId) =>
                        (answer as { create: boolean }).create
                            ? mintCreatureTokens(state, 'boo_token', chooserId, 1) : [],
                },
                throw: {
                    name: 'Minsc: sacrifice which creature?',
                    validateAnswer: (state, _choice, answer, chooserId) => {
                        const a = answer as { sacrifice?: unknown };
                        if (typeof a.sacrifice !== 'string') return 'Answer must be { sacrifice: <your creature id> }.';
                        const perm = (state.fields.battlefield[chooserId] || []).find(c => c.id === a.sacrifice);
                        return perm && isCreatureNow(state, perm) ? true : `'${a.sacrifice}' is not a creature you control.`;
                    },
                    resolveChoice: (state, choice, answer, chooserId) => {
                        const a = answer as { sacrifice: string };
                        const perm = (state.fields.battlefield[chooserId] || []).find(c => c.id === a.sacrifice);
                        if (!perm) return [];
                        // X and Hamster-ness are the sacrificed creature's
                        // last-known values, stamped onto the reflexive
                        // "when you do" ability (targeted-trigger pattern).
                        const x = calculatePower(state, perm);
                        const hamster = currentSubtypes(state, perm).includes('Hamster');
                        return [
                            { type: 'CREATURE_DIED', payload: { entityId: perm.id, toZone: 'graveyard', controllerId: chooserId, permanentType: 'creature' } },
                            ...mintAbilityOnStack(state, abilityTemplateId('minsc_and_boo', 'hurl'), perm.id, chooserId, [], choice.id, { targetsPending: true, x, hamster }),
                            ...postChoice(state, choiceTemplateId('minsc_and_boo', 'aim_hurl'), chooserId, {}, choice.id),
                        ];
                    },
                },
                aim_hurl: {
                    targeted: true,
                    name: 'Minsc: the thrown creature deals its power to any target',
                    validateAnswer: (state, _choice, answer) => {
                        const t = (answer as { target?: unknown })?.target;
                        if (typeof t !== 'string') return 'Answer must be { target }.';
                        return anyTargetAnswer(state, t) ? true : `'${t}' is not a legal target.`;
                    },
                    resolveChoice: (state, _choice, answer) =>
                        stampTriggerTargets(state, abilityTemplateId('minsc_and_boo', 'hurl'), [(answer as { target: string }).target]),
                },
            },
        } satisfies MtgCardDef;
