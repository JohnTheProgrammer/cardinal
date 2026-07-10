import { concealEntity, revealEntity, shuffle, shuffleField as shuffleFieldAction } from '../../../../engine/index.js';
import { GameAction } from '../../../../engine/types.js';
import { MtgCardDef, choiceTemplateId } from '../../types.js';
import { postChoice } from '../../utils.js';
import { moveEntity } from '../../writes.js';

export const ponder = {
            id: 'ponder', name: 'Ponder', types: ['sorcery'], manaCost: 'U',
            text: 'Look at the top three cards of your library, then put them back in any order. You may shuffle. Draw a card.',
            resolveEffect: (state, instance, controllerId, _targets) => {
                const n = Math.min(3, (state.fields.deck[controllerId] || []).length);
                return [
                    revealEntity({ field: 'deck', fieldPlayerId: controllerId, index: 0, amount: n, toPlayers: [controllerId] }),
                    ...postChoice(state, choiceTemplateId('ponder', 'arrange'), controllerId, { n }, instance.id),
                ];
            },
            choices: {
                arrange: {
                    name: 'Ponder: reorder the top three (first on top), or shuffle',
                    validateAnswer: (state, choice, answer, chooserId) => {
                        const a = answer as { shuffle?: unknown; order?: unknown };
                        if (a.shuffle === true) return true;
                        const n = choice.counters!.n as number;
                        const top = (state.fields.deck[chooserId] || []).slice(0, n).map(c => c.id);
                        if (!Array.isArray(a.order) || a.order.length !== n
                            || [...a.order].sort().join() !== [...top].sort().join()) {
                            return `Answer must be { shuffle: true } or { order: [...] } — a permutation of the top ${n} card ids.`;
                        }
                        return true;
                    },
                    resolveChoice: (state, choice, answer, chooserId) => {
                        const a = answer as { shuffle?: boolean; order?: string[] };
                        const actions: GameAction[] = [];
                        if (a.shuffle === true) {
                            const n = choice.counters!.n as number;
                            const seen = (state.fields.deck[chooserId] || []).slice(0, n).map(c => c.id);
                            if (seen.length) actions.push(concealEntity({ entityIds: seen }));
                            actions.push(shuffleFieldAction({ field: 'deck', playerId: chooserId }));
                        } else {
                            actions.push(...a.order!.slice().reverse().map(id =>
                                moveEntity({ entityId: id, toField: 'deck', toPlayerId: chooserId, index: 0 })));
                            // The reordered top three never leave the (private)
                            // library — retract the reveal or it's a standing leak
                            // (the shuffle branch above already handles its own).
                            if (a.order!.length) actions.push(concealEntity({ entityIds: a.order! }));
                        }
                        actions.push({ type: 'DRAW_CARD', payload: { playerId: chooserId } });
                        return actions;
                    },
                },
            },
        } satisfies MtgCardDef;
