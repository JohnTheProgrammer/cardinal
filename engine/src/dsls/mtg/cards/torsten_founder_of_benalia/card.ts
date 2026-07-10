import { concealEntity, findEntity, getCardBehavior, revealEntity, shuffleField as shuffleFieldAction } from '../../../../engine/index.js';
import { GameAction } from '../../../../engine/types.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields, choiceTemplateId } from '../../types.js';
import { enumerateIdSubsets, expireSourceNotOnBattlefield, mintCreatureTokens, postChoice } from '../../utils.js';
import { moveEntity } from '../../writes.js';

/** Torsten, Founder of Benalia — ETB reveal top 7, put ANY NUMBER of
         *  creature/land cards to hand, rest to the bottom in a random order
         *  (Once Upon a Time's dig generalized to a multi-select); dies → seven
         *  1/1 white Soldiers (one mint call — count 7 reads one sequence). */
export const torsten_founder_of_benalia = {
            id: 'torsten_founder_of_benalia', name: 'Torsten, Founder of Benalia', types: ['creature'], manaCost: '5GW',
            text: 'When Torsten enters, reveal the top seven cards of your library. Put any number of creature and/or land cards from among them into your hand and the rest on the bottom of your library in a random order. When Torsten dies, create seven 1/1 white Soldier creature tokens.',
            supertypes: ['Legendary'], subtypes: ['Human', 'Soldier'], colors: ['G', 'W'], power: 7, toughness: 7,
            triggers: {
                muster: {
                    on: 'PERMANENT_ENTERED',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        if ((action.payload?.entityId as string | undefined) !== self.id) return [];
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller) return [];
                        const n = Math.min(7, (state.fields.deck[controller] || []).length);
                        if (n === 0) return [];
                        return [
                            revealEntity({ field: 'deck', fieldPlayerId: controller, index: 0, amount: n, toPlayers: [controller] }),
                            ...postChoice(state, choiceTemplateId('torsten_founder_of_benalia', 'sift'), controller, { n }, index),
                        ];
                    },
                },
                fall: {
                    on: 'CREATURE_DIED',
                    looksBack: true,
                    handle: (state, self, action, index) => {
                        if ((action.payload?.entityId as string | undefined) !== self.id) return [];
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId
                            ?? (action.payload?.controllerId as string | undefined);
                        return controller ? mintCreatureTokens(state, 'soldier_token', controller, 7, { uniq: index }) : [];
                    },
                },
            },
            choices: {
                sift: {
                    name: 'Torsten: put any number of creature/land cards to hand; the rest go to the bottom in a random order',
                    validateAnswer: (state, choice, answer, chooserId) => {
                        const take = (answer as { take?: unknown })?.take;
                        if (!Array.isArray(take) || new Set(take).size !== take.length) {
                            return 'Answer must be { take: [distinct card ids] } (possibly empty).';
                        }
                        const n = choice.counters!.n as number;
                        const top = (state.fields.deck[chooserId] || []).slice(0, n);
                        for (const id of take) {
                            if (typeof id !== 'string') return 'take ids must be strings.';
                            const card = top.find(c => c.id === id);
                            if (!card) return `'${String(id)}' is not among the top ${n}.`;
                            const b = getCardBehavior(getMtgDsl(), card);
                            if (!b.types.includes('creature') && !b.types.includes('land')) {
                                return `'${card.name}' is not a creature or land.`;
                            }
                        }
                        return true;
                    },
                    // `{take: [any number of the revealed creature/land ids]}` — an
                    // id-array the generic soup never brews; enumerate subsets of the
                    // revealed top-n that are creatures or lands (the top-n were
                    // revealed to the chooser, so they resolve in their view).
                    enumerateAnswers: (state, choice, chooserId) => {
                        const n = choice.counters!.n as number;
                        const takeable = (state.fields.deck[chooserId] || []).slice(0, n)
                            .filter(c => {
                                const b = getCardBehavior(getMtgDsl(), c);
                                return b.types.includes('creature') || b.types.includes('land');
                            })
                            .map(c => c.id);
                        return enumerateIdSubsets(takeable, 0, takeable.length).map(take => ({ take }));
                    },
                    resolveChoice: (state, choice, answer, chooserId) => {
                        const take = (answer as { take: string[] }).take;
                        const n = choice.counters!.n as number;
                        const top = (state.fields.deck[chooserId] || []).slice(0, n);
                        const actions: GameAction[] = [];
                        for (const id of take) {
                            actions.push(revealEntity({ entityIds: [id], toPlayers: 'all' }));
                            actions.push(moveEntity({ entityId: id, toField: 'hand', toPlayerId: chooserId }));
                            // The public "taken" reveal is momentary — the card
                            // then sits in (private) hand, so retract it or it
                            // stays known to every player forever (a standing leak).
                            actions.push(concealEntity({ entityIds: [id] }));
                        }
                        const rest: string[] = [];
                        for (const c of top) {
                            if (take.includes(c.id)) continue;
                            rest.push(c.id);
                            actions.push(concealEntity({ entityIds: [c.id] }));
                            actions.push(moveEntity({ entityId: c.id, toField: 'deck', toPlayerId: chooserId }));
                        }
                        if (rest.length > 1) actions.push(shuffleFieldAction({ field: 'deck', playerId: chooserId, entityIds: rest }));
                        return actions;
                    },
                },
            },
        } satisfies MtgCardDef;
