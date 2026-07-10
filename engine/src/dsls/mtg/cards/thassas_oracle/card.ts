import { concealEntity, findEntity, revealEntity, shuffleField as shuffleFieldAction } from '../../../../engine/index.js';
import { GameAction } from '../../../../engine/types.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields, choiceTemplateId } from '../../types.js';
import { devotionTo, expireSourceNotOnBattlefield, postChoice } from '../../utils.js';
import { modifyCounter, moveEntity } from '../../writes.js';

export const thassas_oracle = {
            id: 'thassas_oracle', name: "Thassa's Oracle", types: ['creature'], manaCost: 'UU',
            text: 'When this creature enters, look at the top X cards of your library, where X is your devotion to blue. Put up to one of them on top of your library and the rest on the bottom of your library in a random order. If X is greater than or equal to the number of cards in your library, you win the game.',
            subtypes: ['Merfolk', 'Wizard'], power: 1, toughness: 3,
            triggers: {
                omen: {
                    on: 'PERMANENT_ENTERED',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        if ((action.payload?.entityId as string | undefined) !== self.id) return [];
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)!.playerId!;
                        const x = devotionTo(state, controller, 'U');
                        const deckN = (state.fields.deck[controller] || []).length;
                        if (x >= deckN) {
                            // The win happens during resolution — the arrange
                            // is unobservable past it.
                            return [
                                modifyCounter({ counterId: 'winner', operation: 'set', value: controller }),
                                modifyCounter({ counterId: 'game_over', operation: 'set', value: true }),
                            ];
                        }
                        if (x === 0) return [];
                        return [
                            revealEntity({ field: 'deck', fieldPlayerId: controller, index: 0, amount: x, toPlayers: [controller] }),
                            ...postChoice(state, choiceTemplateId('thassas_oracle', 'arrange'), controller, { n: x }, index),
                        ];
                    },
                },
            },
            choices: {
                arrange: {
                    name: "Thassa's Oracle: keep up to one on top; the rest go to the bottom in a random order",
                    validateAnswer: (state, choice, answer, chooserId) => {
                        const t = (answer as { top?: unknown })?.top;
                        if (t === null || t === undefined) return true;
                        if (typeof t !== 'string') return 'Answer must be { top: <card id> } or { top: null }.';
                        const n = choice.counters!.n as number;
                        return (state.fields.deck[chooserId] || []).slice(0, n).some(c => c.id === t)
                            ? true : `'${t}' is not among the top ${n}.`;
                    },
                    resolveChoice: (state, choice, answer, chooserId) => {
                        const t = (answer as { top?: string | null }).top;
                        const n = choice.counters!.n as number;
                        const top = (state.fields.deck[chooserId] || []).slice(0, n);
                        const actions: GameAction[] = [];
                        const rest: string[] = [];
                        for (const c of top) {
                            if (c.id === t) continue; // the kept card stays on top
                            rest.push(c.id);
                            actions.push(concealEntity({ entityIds: [c.id] }));
                            actions.push(moveEntity({ entityId: c.id, toField: 'deck', toPlayerId: chooserId }));
                        }
                        // The kept card never moves (it's already on top), so its
                        // own reveal needs an explicit retraction too — it stays on
                        // the (private) library, and an un-concealed reveal there is
                        // a standing leak.
                        if (t) actions.push(concealEntity({ entityIds: [t] }));
                        if (rest.length > 1) {
                            actions.push(shuffleFieldAction({ field: 'deck', playerId: chooserId, entityIds: rest }));
                        }
                        return actions;
                    },
                },
            },
        } satisfies MtgCardDef;
