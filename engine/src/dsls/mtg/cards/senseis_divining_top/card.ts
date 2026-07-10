import { concealEntity, findEntity, revealEntity } from '../../../../engine/index.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields, choiceTemplateId } from '../../types.js';
import { postChoice } from '../../utils.js';
import { moveEntity } from '../../writes.js';

export const senseis_divining_top = {
            id: 'senseis_divining_top', name: "Sensei's Divining Top", types: ['artifact'], manaCost: '1',
            text: "{1}: Look at the top three cards of your library, then put them back in any order. {T}: Draw a card, then put Sensei's Divining Top on top of its owner's library.",
            abilities: {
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
            },
            choices: {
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
            },
        } satisfies MtgCardDef;
