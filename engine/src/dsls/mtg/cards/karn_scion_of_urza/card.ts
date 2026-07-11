import { concealEntity, modifyEntityCounter, revealEntity } from '../../../../engine/index.js';
import { GameAction } from '../../../../engine/types.js';
import { MtgCardDef, choiceTemplateId } from '../../types.js';
import { mintCreatureTokens, postChoice } from '../../utils.js';
import { moveEntity } from '../../writes.js';

/** Karn, Scion of Urza — +1: reveal top two, an OPPONENT chooses which
         *  goes to your hand; the other is exiled with a silver stamp (a plain
         *  counter naming the owner, the jailedBy idiom). −1: reclaim any of
         *  your silver-stamped exiles. −2: the famous Construct CDA token. */
export const karn_scion_of_urza = {
            id: 'karn_scion_of_urza', name: 'Karn, Scion of Urza', types: ['planeswalker'], manaCost: '4',
            text: '+1: Reveal the top two cards of your library. An opponent chooses one of them. Put that card into your hand and exile the other with a silver counter on it.\n−1: Put a card you own with a silver counter on it from exile into your hand.\n−2: Create a 0/0 colorless Construct artifact creature token with "This token gets +1/+1 for each artifact you control."',
            supertypes: ['Legendary'], subtypes: ['Karn'], loyalty: 5,
            abilities: {
                probe: {
                    name: 'Karn +1: reveal two, an opponent picks your card', loyaltyCost: 1,
                    resolveEffect: (state, instance, controllerId, _targets) => {
                        const top = (state.fields.deck[controllerId] || []).slice(0, 2);
                        if (top.length === 0) return [];
                        const opp = state.players.find(p => p !== controllerId);
                        if (!opp) return [];
                        return [
                            revealEntity({ field: 'deck', fieldPlayerId: controllerId, index: 0, amount: top.length, toPlayers: 'all' }),
                            ...postChoice(state, choiceTemplateId('karn_scion_of_urza', 'judge'), opp, { ids: top.map(c => c.id).join(','), owner: controllerId }, instance.id),
                        ];
                    },
                },
                reclaim: {
                    name: 'Karn −1: reclaim a silver-countered exile', loyaltyCost: -1,
                    resolveEffect: (state, instance, controllerId, _targets) =>
                        (state.fields.exile[controllerId] || []).some(c => c.counters?.silverBy === controllerId)
                            ? postChoice(state, choiceTemplateId('karn_scion_of_urza', 'retrieve'), controllerId, {}, instance.id)
                            : [],
                },
                assemble: {
                    name: 'Karn −2: create a Construct', loyaltyCost: -2,
                    resolveEffect: (state, instance, controllerId, _targets) =>
                        mintCreatureTokens(state, 'construct_token', (instance.counters?.controller as string | undefined) ?? controllerId, 1),
                },
            },
            choices: {
                judge: {
                    name: "Karn: choose which revealed card goes to their hand",
                    // Authored enumeration (batch-5 pool sweep, task #6): the answer
                    // key is not soup-brewable — latent-unanswerable until enumerated.
                    enumerateAnswers: (_state, choice) =>
                        (((choice.counters?.ids as string) || '').split(',').filter(Boolean)).map(card => ({ card })),
                    validateAnswer: (_state, choice, answer) => {
                        const t = (answer as { card?: unknown })?.card;
                        const ids = ((choice.counters!.ids as string) || '').split(',').filter(Boolean);
                        return typeof t === 'string' && ids.includes(t) ? true : 'Answer must be { card: <one of the revealed ids> }.';
                    },
                    resolveChoice: (state, choice, answer) => {
                        const ids = ((choice.counters!.ids as string) || '').split(',').filter(Boolean);
                        const owner = choice.counters!.owner as string;
                        const picked = (answer as { card: string }).card;
                        const actions: GameAction[] = [];
                        for (const id of ids) {
                            if (!(state.fields.deck[owner] || []).some(c => c.id === id)) continue;
                            if (id === picked) {
                                actions.push(moveEntity({ entityId: id, toField: 'hand', toPlayerId: owner }));
                            } else {
                                actions.push(moveEntity({ entityId: id, toField: 'exile', toPlayerId: owner }));
                                actions.push(modifyEntityCounter({ entityId: id, counterKey: 'silverBy', operation: 'set', value: owner }));
                            }
                        }
                        // Retract the reveal for the whole revealed set — the
                        // exiled card is moot (exile is public) but the taken one
                        // sits in (private) hand, and an un-concealed reveal there
                        // is a standing leak.
                        if (ids.length) actions.push(concealEntity({ entityIds: ids }));
                        return actions;
                    },
                },
                retrieve: {
                    name: 'Karn: put which silver-countered card into your hand?',
                    // Authored enumeration (batch-5 pool sweep): silver-countered
                    // exiles you own — latent-unanswerable via the soup otherwise.
                    enumerateAnswers: (state, _choice, chooserId) =>
                        (state.fields.exile[chooserId] || [])
                            .filter(c => c.counters?.silverBy === chooserId)
                            .map(c => ({ card: c.id })),
                    validateAnswer: (state, _choice, answer, chooserId) => {
                        const t = (answer as { card?: unknown })?.card;
                        if (typeof t !== 'string') return 'Answer must be { card: <exiled card id> }.';
                        const card = (state.fields.exile[chooserId] || []).find(c => c.id === t);
                        return card && card.counters?.silverBy === chooserId ? true : `'${t}' is not a silver-countered card you own in exile.`;
                    },
                    resolveChoice: (state, _choice, answer, chooserId) => {
                        const t = (answer as { card: string }).card;
                        if (!(state.fields.exile[chooserId] || []).some(c => c.id === t)) return [];
                        return [
                            modifyEntityCounter({ entityId: t, counterKey: 'silverBy', operation: 'set', value: '' }),
                            moveEntity({ entityId: t, toField: 'hand', toPlayerId: chooserId }),
                        ];
                    },
                },
            },
        } satisfies MtgCardDef;
