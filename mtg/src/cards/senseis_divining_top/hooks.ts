/** Bespoke hooks for senseis_divining_top — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { concealEntity, findEntity, revealEntity } from '@cardinal/engine/engine/index.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields, choiceTemplateId } from '../../types.js';
import { postChoice } from '../../utils.js';
import { moveEntity } from '../../writes.js';

export const abilities: NonNullable<MtgCardDef['abilities']> = {
                peek: {
                    name: "Sensei's Divining Top: rearrange the top three", manaCost: '1',
                    resolveEffect: (state, instance, controllerId, _targets) => {
                        const n = Math.min(3, (state.fields.deck[controllerId] || []).length);
                        if (n === 0) return [];
                        return [
                            revealEntity({ field: 'deck', fieldPlayerId: controllerId, index: 0, amount: n, toPlayers: [controllerId] }),
                            ...postChoice(state, choiceTemplateId('senseis_divining_top', 'arrange'), controllerId, { n }, instance.id),
                        ];
                    },
                },
                spin: {
                    name: "Sensei's Divining Top: draw, then put it on top", tapCost: true,
                    resolveEffect: (state, instance, controllerId, _targets) => {
                        const source = instance.counters!.source as string;
                        const perm = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, source);
                        return [
                            { type: 'DRAW_CARD', payload: { playerId: controllerId } },
                            ...(perm && perm.fieldName === 'battlefield'
                                ? [moveEntity({ entityId: source, toField: 'deck', toPlayerId: ((perm.entity as MtgCardInstance).owner as string | undefined) ?? controllerId, index: 0 })]
                                : []),
                        ];
                    },
                },
            };

export const choices: NonNullable<MtgCardDef['choices']> = {
                arrange: {
                    name: "Sensei's Divining Top: reorder the top three (first on top)",
                    validateAnswer: (state, choice, answer, chooserId) => {
                        const a = answer as { order?: unknown };
                        const n = choice.counters!.n as number;
                        const top = (state.fields.deck[chooserId] || []).slice(0, n).map(c => c.id);
                        if (!Array.isArray(a.order) || a.order.length !== n
                            || [...a.order].sort().join() !== [...top].sort().join()) {
                            return `Answer must be { order: [...] } — a permutation of the top ${n} card ids.`;
                        }
                        return true;
                    },
                    resolveChoice: (_state, _choice, answer, chooserId) => {
                        const order = (answer as { order: string[] }).order;
                        return [
                            ...order.slice().reverse().map(id =>
                                moveEntity({ entityId: id, toField: 'deck', toPlayerId: chooserId, index: 0 })),
                            // None of the three ever leave the (private) library —
                            // retract the peek-time reveal or it's a standing leak.
                            ...(order.length ? [concealEntity({ entityIds: order })] : []),
                        ];
                    },
                },
            };
