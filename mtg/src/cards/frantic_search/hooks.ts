/** Bespoke hooks for frantic_search — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { getCardBehavior, modifyEntityCounter } from '@cardinal/engine/engine/index.js';
import { GameAction } from '@cardinal/engine/engine/types.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, choiceTemplateId } from '../../types.js';
import { postChoice } from '../../utils.js';

export const resolveEffect: NonNullable<MtgCardDef['resolveEffect']> = (state, instance, controllerId, _targets) => [
                { type: 'DRAW_CARD', payload: { playerId: controllerId, count: 2 } },
                ...postChoice(state, choiceTemplateId('frantic_search', 'churn'), controllerId, {}, instance.id),
            ];

export const choices: NonNullable<MtgCardDef['choices']> = {
                churn: {
                    name: 'Frantic Search: discard two cards, untap up to three lands',
                    validateAnswer: (state, _choice, answer, chooserId) => {
                        const a = answer as { discard?: unknown; untap?: unknown };
                        const need = Math.min(2, (state.fields.hand[chooserId] || []).length);
                        if (!Array.isArray(a.discard) || a.discard.length !== need
                            || new Set(a.discard).size !== a.discard.length
                            || (a.discard as unknown[]).some(id => typeof id !== 'string'
                                || !(state.fields.hand[chooserId] || []).some(c => c.id === id))) {
                            return `Answer must discard exactly ${need} distinct card(s) from your hand.`;
                        }
                        const untap = a.untap ?? [];
                        if (!Array.isArray(untap) || untap.length > 3
                            || (untap as unknown[]).some(id => typeof id !== 'string'
                                || !(state.fields.battlefield[chooserId] || []).some(c => c.id === id
                                    && getCardBehavior(getMtgDsl(), c).types.includes('land')))) {
                            return 'untap must name up to three lands you control.';
                        }
                        return true;
                    },
                    // `{discard: [need distinct hand ids]}` (untap defaults to none) is a
                    // multi-element-array shape the generic candidate soup never brews,
                    // so without this hook the discarding seat is offered ZERO legal
                    // SUBMIT_CHOICE answers and a seat-only client hard-stalls. Enumerate
                    // the discard combination space C(hand, need) lexicographically,
                    // bounded; each candidate validateAnswer accepts (untap omitted → []).
                    // The client composes the optional land-untap; validateAnswer stays
                    // the authority.
                    enumerateAnswers: (state, _choice, chooserId) => {
                        const hand = (state.fields.hand[chooserId] || []).map(c => c.id);
                        const need = Math.min(2, hand.length);
                        if (need === 0) return [{ discard: [] }];
                        const CAP = 50;
                        const out: unknown[] = [];
                        const combo: number[] = [];
                        const build = (start: number): boolean => {
                            if (combo.length === need) { out.push({ discard: combo.map(i => hand[i]!) }); return out.length < CAP; }
                            for (let i = start; i <= hand.length - (need - combo.length); i++) {
                                combo.push(i); const go = build(i + 1); combo.pop();
                                if (!go) return false;
                            }
                            return true;
                        };
                        build(0);
                        return out;
                    },
                    resolveChoice: (_state, _choice, answer, chooserId) => {
                        const a = answer as { discard: string[]; untap?: string[] };
                        return [
                            ...a.discard.map(id => ({ type: 'DISCARD_CARD', payload: { playerId: chooserId, cardId: id } } as GameAction)),
                            ...(a.untap ?? []).map(id => modifyEntityCounter({ entityId: id, counterKey: 'tapped', operation: 'set', value: false })),
                        ];
                    },
                },
            };
