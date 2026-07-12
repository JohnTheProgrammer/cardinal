import { findEntity, getCardBehavior, modifyEntityCounter } from '../../../../engine/index.js';
import { GameAction } from '../../../../engine/types.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields, abilityTemplateId, choiceTemplateId } from '../../types.js';
import { canForceSacrifice, cardColors, currentSubtypes, currentTypes, isCreatureNow, mintAbilityOnStack, mintCreatureTokens, postChoice, stampTriggerTargets } from '../../utils.js';
import { moveEntity } from '../../writes.js';

export const ajani_nacatl_avenger = {
            id: 'ajani_nacatl_avenger', name: 'Ajani, Nacatl Avenger', types: ['planeswalker'],
            text: '+2: Put a +1/+1 counter on each Cat you control. 0: Create a 2/1 white Cat Warrior creature token. When you do, if you control a red permanent other than Ajani, he deals damage equal to the number of creatures you control to any target. −4: Each opponent chooses an artifact, a creature, an enchantment, and a planeswalker from among the nonland permanents they control, then sacrifices the rest.',
            colors: ['R', 'W'],
            supertypes: ['Legendary'], subtypes: ['Ajani'], loyalty: 3,
            abilities: {
                pride: {
                    name: 'Ajani +2: counters on Cats', loyaltyCost: 2,
                    resolveEffect: (state, instance, controllerId, _targets) =>
                        (state.fields.battlefield[controllerId] || [])
                            .filter(c => isCreatureNow(state, c) && currentSubtypes(state, c).includes('Cat'))
                            .map(c => modifyEntityCounter({ entityId: c.id, counterKey: 'plus1', operation: 'add', value: 1 })),
                },
                recruit: {
                    name: 'Ajani 0: a Cat Warrior (red rider: damage equal to your creatures)', loyaltyCost: 0,
                    resolveEffect: (state, instance, controllerId, _targets) => {
                        const actions = mintCreatureTokens(state, 'cat_warrior_token', controllerId, 1);
                        const source = instance.counters!.source as string;
                        // "When you do, if you control a red permanent other
                        // than Ajani" — the reflexive rider, checked as the
                        // token is created; the damage is a stacked
                        // targeted-trigger ability, X counted at RESOLUTION.
                        const red = (state.fields.battlefield[controllerId] || []).some(c =>
                            c.id !== source && cardColors(getCardBehavior(getMtgDsl(), c)).includes('R'));
                        if (red) {
                            actions.push(...mintAbilityOnStack(state, abilityTemplateId('ajani_nacatl_avenger', 'pounce'), source, controllerId, [], instance.id, { targetsPending: true }));
                            actions.push(...postChoice(state, choiceTemplateId('ajani_nacatl_avenger', 'aim'), controllerId, {}, instance.id));
                        }
                        return actions;
                    },
                },
                pounce: {
                    activated: false,
                    resolveEffect: (state, instance) => {
                        const t = instance.counters?.targets as string | undefined;
                        if (!t) return [];
                        const controller = instance.counters?.controller as string;
                        if (!state.players.includes(t)) {
                            const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, t);
                            if (!loc || loc.fieldName !== 'battlefield') return [];
                        }
                        const x = (state.fields.battlefield[controller] || []).filter(c => isCreatureNow(state, c)).length;
                        return x > 0 ? [{ type: 'DAMAGE_TARGET', payload: { targetId: t, amount: x, sourceId: instance.counters?.source } }] : [];
                    },
                },
                wrath: {
                    name: 'Ajani −4: opponents keep one of each type, sacrifice the rest', loyaltyCost: -4,
                    resolveEffect: (state, instance, controllerId, _targets) =>
                        state.players.filter(p => p !== controllerId).flatMap(p =>
                            // Oracle: choose "from among the NONLAND permanents" — a
                            // player controlling only lands has nothing to keep or
                            // sacrifice, so post no pick (totality: never a no-op prompt).
                            (state.fields.battlefield[p] || []).some(c => !currentTypes(state, c).includes('land'))
                            && canForceSacrifice(state, p, controllerId)
                                ? postChoice(state, choiceTemplateId('ajani_nacatl_avenger', 'spare'), p, {}, `${instance.id}_${p}`)
                                : []),
                },
            },
            choices: {
                aim: {
                    targeted: true,
                    name: 'Ajani: damage equal to the number of creatures you control, to any target',
                    validateAnswer: (state, _choice, answer) => {
                        const t = (answer as { target?: unknown })?.target;
                        if (typeof t !== 'string') return 'Answer must be { target }.';
                        if (state.players.includes(t)) return true;
                        const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, t);
                        return loc && loc.fieldName === 'battlefield' ? true : `'${t}' is not a legal target.`;
                    },
                    resolveChoice: (state, _choice, answer) =>
                        stampTriggerTargets(state, abilityTemplateId('ajani_nacatl_avenger', 'pounce'), [(answer as { target: string }).target]),
                },
                spare: {
                    name: 'Ajani −4: choose an artifact, a creature, an enchantment, and a planeswalker to keep',
                    validateAnswer: (state, _choice, answer, chooserId) => {
                        const keep = (answer as { keep?: unknown })?.keep;
                        if (typeof keep !== 'object' || keep === null || Array.isArray(keep)) {
                            return 'Answer must be { keep: { artifact?, creature?, enchantment?, planeswalker? } }.';
                        }
                        const pool = (state.fields.battlefield[chooserId] || [])
                            .filter(c => !currentTypes(state, c).includes('land'));
                        for (const type of ['artifact', 'creature', 'enchantment', 'planeswalker'] as const) {
                            const ofType = pool.filter(c => currentTypes(state, c).includes(type));
                            const named = (keep as Record<string, unknown>)[type];
                            if (ofType.length === 0) {
                                if (named !== undefined && named !== null) return `You control no nonland ${type} to keep.`;
                                continue;
                            }
                            if (typeof named !== 'string' || !ofType.some(c => c.id === named)) {
                                return `Choose exactly one ${type} to keep (a multi-type permanent may fill several slots).`;
                            }
                        }
                        return true;
                    },
                    // `{keep: {artifact?, creature?, enchantment?, planeswalker?}}` names
                    // one id per present type — a nested shape the generic soup never
                    // brews, so without this hook the seat is offered ZERO legal
                    // SUBMIT_CHOICE answers and a seat-only client hard-stalls. Emit a
                    // representative answer that keeps the first of each present type
                    // (validateAnswer accepts it); the combinatorial product of choices
                    // is left for the client to compose, with validateAnswer the authority.
                    enumerateAnswers: (state, _choice, chooserId) => {
                        const pool = (state.fields.battlefield[chooserId] || [])
                            .filter(c => !currentTypes(state, c).includes('land'));
                        const keep: Record<string, string> = {};
                        for (const type of ['artifact', 'creature', 'enchantment', 'planeswalker'] as const) {
                            const first = pool.find(c => currentTypes(state, c).includes(type));
                            if (first) keep[type] = first.id;
                        }
                        return [{ keep }];
                    },
                    resolveChoice: (state, _choice, answer, chooserId) => {
                        const keep = (answer as { keep: Record<string, string | null | undefined> }).keep;
                        const kept = new Set(Object.values(keep).filter((v): v is string => typeof v === 'string'));
                        return (state.fields.battlefield[chooserId] || [])
                            .filter(c => !kept.has(c.id) && !currentTypes(state, c).includes('land'))
                            .flatMap(c => {
                                if (isCreatureNow(state, c)) return [{ type: 'CREATURE_DIED', payload: { entityId: c.id, toZone: 'graveyard', controllerId: chooserId, permanentType: 'creature' } } as GameAction];
                                if (currentTypes(state, c).includes('planeswalker')) return [{ type: 'CREATURE_DIED', payload: { entityId: c.id, toZone: 'graveyard', controllerId: chooserId, permanentType: 'planeswalker' } } as GameAction];
                                return [moveEntity({ entityId: c.id, toField: 'graveyard', toPlayerId: (c.owner as string | undefined) ?? chooserId })];
                            });
                    },
                },
            },
        } satisfies MtgCardDef;
