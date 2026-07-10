import { findEntity } from '../../../../engine/index.js';
import { GameAction } from '../../../../engine/types.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields, choiceTemplateId } from '../../types.js';
import { currentTypes, enumerateIdCombinations, gainControl, mintEmblem, postChoice } from '../../utils.js';

export const dack_fayden = {
            id: 'dack_fayden', name: 'Dack Fayden', types: ['planeswalker'], manaCost: '1UR',
            text: '+1: Target player draws two cards, then discards two cards. −2: Gain control of target artifact. −6: You get an emblem with "Whenever you cast a spell that targets one or more permanents, gain control of those permanents."',
            supertypes: ['Legendary'], subtypes: ['Dack'], loyalty: 3,
            abilities: {
                loot: {
                    name: 'Dack +1: target player draws two, discards two', loyaltyCost: 1,
                    validateTargets: (state, targets) =>
                        targets.length === 1 && state.players.includes(targets[0]!)
                            ? true : 'Requires exactly one target player.',
                    resolveEffect: (state, instance, _c, targets) => [
                        { type: 'DRAW_CARD', payload: { playerId: targets[0]!, count: 2 } },
                        ...postChoice(state, choiceTemplateId('dack_fayden', 'toss'), targets[0]!, {}, instance.id),
                    ],
                },
                heist: {
                    name: 'Dack −2: gain control of target artifact', loyaltyCost: -2,
                    validateTargets: (state, targets) => {
                        const loc = targets.length === 1 ? findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, targets[0]!) : null;
                        return loc && loc.fieldName === 'battlefield' && currentTypes(state, loc.entity as MtgCardInstance).includes('artifact')
                            ? true : 'Requires one target artifact.';
                    },
                    resolveEffect: (state, instance, _c, targets) =>
                        gainControl(state, targets[0]!, instance.counters!.controller as string),
                },
                emblemize: {
                    name: 'Dack −6: the greatest-thief emblem', loyaltyCost: -6,
                    resolveEffect: (state, _instance, controllerId, _targets) =>
                        mintEmblem(state, controllerId, 'dack_emblem'),
                },
            },
            choices: {
                toss: {
                    name: 'Dack Fayden: discard two cards',
                    validateAnswer: (state, _choice, answer, chooserId) => {
                        const a = (answer as { discard?: unknown })?.discard;
                        const need = Math.min(2, (state.fields.hand[chooserId] || []).length);
                        if (!Array.isArray(a) || a.length !== need || new Set(a).size !== a.length
                            || (a as unknown[]).some(id => typeof id !== 'string'
                                || !(state.fields.hand[chooserId] || []).some(c => c.id === id))) {
                            return `Answer must be { discard: [${need} distinct card id(s)] }.`;
                        }
                        return true;
                    },
                    // `{discard: [min(2,|hand|) distinct hand ids]}` — an id-array the
                    // generic soup never brews; enumerate the combination space.
                    enumerateAnswers: (state, _choice, chooserId) => {
                        const hand = (state.fields.hand[chooserId] || []).map(c => c.id);
                        return enumerateIdCombinations(hand, Math.min(2, hand.length)).map(discard => ({ discard }));
                    },
                    resolveChoice: (_state, _choice, answer, chooserId) =>
                        ((answer as { discard: string[] }).discard).map(id =>
                            ({ type: 'DISCARD_CARD', payload: { playerId: chooserId, cardId: id } } as GameAction)),
                },
            },
        } satisfies MtgCardDef;
