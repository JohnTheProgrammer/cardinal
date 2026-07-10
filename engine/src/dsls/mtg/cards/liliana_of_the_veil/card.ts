import { findEntity } from '../../../../engine/index.js';
import { GameAction } from '../../../../engine/types.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields, choiceTemplateId } from '../../types.js';
import { canForceSacrifice, enumerateIdSubsets, forceSacrifice, isCreatureNow, postChoice } from '../../utils.js';
import { moveEntity } from '../../writes.js';

export const liliana_of_the_veil = {
            id: 'liliana_of_the_veil', name: 'Liliana of the Veil', types: ['planeswalker'], manaCost: '1BB',
            text: '+1: Each player discards a card. −2: Target player sacrifices a creature. −6: Two piles; they sacrifice one.',
            supertypes: ['Legendary'], subtypes: ['Liliana'], loyalty: 3,
            abilities: {
                drain_minds: {
                    name: 'Liliana +1: each player discards', loyaltyCost: 1,
                    // causer = Liliana's controller rides the toss choice so a
                    // Tamiyo controller's forced discard is prevented (symmetric,
                    // but opponent-CONTROLLED for the protected opponent).
                    resolveEffect: (state, instance, controllerId, _targets) =>
                        state.players.flatMap(p =>
                            (state.fields.hand[p] || []).length > 0
                                ? postChoice(state, choiceTemplateId('liliana_of_the_veil', 'toss'), p, { causer: controllerId }, `${instance.id}_${p}`)
                                : []),
                },
                edict: {
                    name: 'Liliana −2: target player sacrifices a creature', loyaltyCost: -2,
                    validateTargets: (state, targets) =>
                        targets.length === 1 && state.players.includes(targets[0]!)
                            ? true : 'Requires one target player.',
                    resolveEffect: (state, instance, controllerId, targets) =>
                        forceSacrifice(state, targets[0]!, {
                            causer: controllerId, mode: 'nontoken_or_token',
                            qualifies: (s, c) => isCreatureNow(s, c), uniq: instance.id,
                        }),
                },
                sunder: {
                    name: 'Liliana −6: two piles, they keep one', loyaltyCost: -6,
                    validateTargets: (state, targets) =>
                        targets.length === 1 && state.players.includes(targets[0]!)
                            ? true : 'Requires one target player.',
                    resolveEffect: (state, instance, controllerId, targets) =>
                        (state.fields.battlefield[targets[0]!] || []).length > 0
                        && canForceSacrifice(state, targets[0]!, controllerId)
                            ? postChoice(state, choiceTemplateId('liliana_of_the_veil', 'split'), controllerId, { victim: targets[0]! }, instance.id)
                            : [],
                },
            },
            choices: {
                toss: {
                    name: 'Liliana: discard a card',
                    validateAnswer: (state, _choice, answer, chooserId) => {
                        const t = (answer as { discard?: unknown })?.discard;
                        return typeof t === 'string' && (state.fields.hand[chooserId] || []).some(c => c.id === t)
                            ? true : 'Answer must be { discard: <hand card id> }.';
                    },
                    resolveChoice: (_state, choice, answer, chooserId) => [
                        { type: 'DISCARD_CARD', payload: { playerId: chooserId, cardId: (answer as { discard: string }).discard, causedBy: choice.counters?.causer as string | undefined } },
                    ],
                },
                split: {
                    name: 'Liliana −6: divide their permanents into two piles',
                    validateAnswer: (state, choice, answer) => {
                        const pile = (answer as { pile?: unknown })?.pile;
                        const victim = choice.counters!.victim as string;
                        const all = (state.fields.battlefield[victim] || []).map(c => c.id);
                        if (!Array.isArray(pile) || (pile as unknown[]).some(id => typeof id !== 'string' || !all.includes(id as string))
                            || new Set(pile).size !== pile.length) {
                            return 'Answer must be { pile: [subset of their permanent ids] } (the rest form pile two).';
                        }
                        return true;
                    },
                    // `{pile: [any subset of the victim's permanent ids]}` — an id-array
                    // the generic soup never brews (not even the empty pile); the
                    // victim's battlefield is public, so enumerate a bounded slice of
                    // subsets (the client composes the full split).
                    enumerateAnswers: (state, choice) => {
                        const victim = choice.counters!.victim as string;
                        const all = (state.fields.battlefield[victim] || []).map(c => c.id);
                        return enumerateIdSubsets(all, 0, all.length).map(pile => ({ pile }));
                    },
                    resolveChoice: (state, choice, answer, _chooserId) => {
                        const victim = choice.counters!.victim as string;
                        return postChoice(state, choiceTemplateId('liliana_of_the_veil', 'condemn_pile'), victim, {
                            pile1: JSON.stringify((answer as { pile: string[] }).pile),
                        }, choice.id);
                    },
                },
                condemn_pile: {
                    name: 'Liliana −6: sacrifice which pile?',
                    validateAnswer: (_state, _choice, answer) => {
                        const p = (answer as { sacrifice?: unknown })?.sacrifice;
                        return p === 1 || p === 2 ? true : 'Answer must be { sacrifice: 1 | 2 }.';
                    },
                    resolveChoice: (state, choice, answer, chooserId) => {
                        const pile1 = JSON.parse(choice.counters!.pile1 as string) as string[];
                        const all = (state.fields.battlefield[chooserId] || []).map(c => c.id);
                        const doomed = (answer as { sacrifice: 1 | 2 }).sacrifice === 1
                            ? pile1 : all.filter(id => !pile1.includes(id));
                        return doomed.flatMap(id => {
                            const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, id);
                            if (!loc || loc.fieldName !== 'battlefield') return [];
                            return isCreatureNow(state, loc.entity as MtgCardInstance)
                                ? [{ type: 'CREATURE_DIED', payload: { entityId: id, toZone: 'graveyard', controllerId: chooserId, permanentType: 'creature' } } as GameAction]
                                : [moveEntity({ entityId: id, toField: 'graveyard', toPlayerId: ((loc.entity as MtgCardInstance).owner as string | undefined) ?? chooserId })];
                        });
                    },
                },
            },
        } satisfies MtgCardDef;
