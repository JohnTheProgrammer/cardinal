/** Bespoke hooks for doomsday — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { concealEntity, revealEntity } from '@cardinal/engine/engine/index.js';
import { GameAction } from '@cardinal/engine/engine/types.js';
import { MtgCardDef, choiceTemplateId } from '../../types.js';
import { enumerateIdCombinations, postChoice } from '../../utils.js';
import { modifyCounter, moveEntity } from '../../writes.js';

export const resolveEffect: NonNullable<MtgCardDef['resolveEffect']> = (state, instance, controllerId, _t) => {
                const pool = [...(state.fields.deck[controllerId] || []), ...(state.fields.graveyard[controllerId] || [])];
                const n = Math.min(5, pool.length);
                return [
                    revealEntity({ field: 'deck', fieldPlayerId: controllerId, index: 0, amount: (state.fields.deck[controllerId] || []).length, toPlayers: [controllerId] }),
                    ...postChoice(state, choiceTemplateId('doomsday', 'pile'), controllerId, { n, self: instance.id }, instance.id),
                ];
            };

export const choices: NonNullable<MtgCardDef['choices']> = {
                pile: {
                    name: 'Doomsday: choose five cards (first ends on top); the rest are exiled; lose half your life',
                    validateAnswer: (state, choice, answer, chooserId) => {
                        const cards = (answer as { cards?: unknown })?.cards;
                        const n = choice.counters!.n as number;
                        if (!Array.isArray(cards) || cards.some(c => typeof c !== 'string')
                            || cards.length !== n || new Set(cards).size !== cards.length) {
                            return `Answer must be { cards: [${n} distinct ids, first on top] }.`;
                        }
                        for (const id of cards as string[]) {
                            if (id === choice.counters!.self) return 'Doomsday cannot pile itself (it is resolving).';
                            if (!(state.fields.deck[chooserId] || []).some(c => c.id === id)
                                && !(state.fields.graveyard[chooserId] || []).some(c => c.id === id)) {
                                return `'${id}' is not in your library or graveyard.`;
                            }
                        }
                        return true;
                    },
                    // `{cards: [n distinct library/graveyard ids, first on top]}` — an
                    // id-array the generic soup never brews; enumerate C(pool, n) over
                    // the searcher's library + graveyard (deck revealed to them,
                    // graveyard public), excluding the resolving Doomsday itself. The
                    // pile order is the client's to compose; any index-ordered n-subset
                    // validates.
                    enumerateAnswers: (state, choice, chooserId) => {
                        const n = choice.counters!.n as number;
                        const self = choice.counters!.self as string;
                        const pool = [...(state.fields.deck[chooserId] || []), ...(state.fields.graveyard[chooserId] || [])]
                            .map(c => c.id).filter(id => id !== self);
                        return enumerateIdCombinations(pool, n).map(cards => ({ cards }));
                    },
                    resolveChoice: (state, choice, answer, chooserId) => {
                        const cards = (answer as { cards: string[] }).cards;
                        const keep = new Set(cards);
                        keep.add(choice.counters!.self as string); // the resolving spell is not searched
                        const actions: GameAction[] = [];
                        for (const c of [...(state.fields.deck[chooserId] || []), ...(state.fields.graveyard[chooserId] || [])]) {
                            if (!keep.has(c.id)) {
                                actions.push(moveEntity({ entityId: c.id, toField: 'exile', toPlayerId: chooserId }));
                                // Exile is public by default, so the move above
                                // already makes it visible to everyone — retract the
                                // now-moot reveal (only deck-sourced cards were ever
                                // revealed; graveyard cards were already public).
                                actions.push(concealEntity({ entityIds: [c.id] }));
                            }
                        }
                        // First listed ends on top: insert at index 0 in reverse.
                        for (const id of cards.slice().reverse()) {
                            actions.push(concealEntity({ entityIds: [id] }));
                            actions.push(moveEntity({ entityId: id, toField: 'deck', toPlayerId: chooserId, index: 0 }));
                        }
                        actions.push(modifyCounter({ counterId: 'health', playerId: chooserId, operation: 'add', value: -Math.ceil((state.counters.health[chooserId] ?? 0) / 2) }));
                        return actions;
                    },
                },
            };
