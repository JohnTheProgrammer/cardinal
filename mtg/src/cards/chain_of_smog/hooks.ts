/** Bespoke hooks for chain_of_smog — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { GameAction } from '@cardinal/engine/engine/types.js';
import { MtgCardDef, MtgCardInstance, choiceTemplateId } from '../../types.js';
import { enumerateIdCombinations, mintSpellCopiesOnStack, postChoice } from '../../utils.js';

export const validateTargets: NonNullable<MtgCardDef['validateTargets']> = (state, targets) =>
                targets.length === 1 && state.players.includes(targets[0]!) ? true : 'Requires one target player.';

export const resolveEffect: NonNullable<MtgCardDef['resolveEffect']> = (state, instance, _controllerId, targets) => {
                const victim = targets[0]!;
                const n = Math.min(2, (state.fields.hand[victim] || []).length);
                return [
                    ...(n > 0 ? postChoice(state, choiceTemplateId('chain_of_smog', 'toss'), victim, { n, spell: instance.id }, `${instance.id}_toss`) : []),
                    ...postChoice(state, choiceTemplateId('chain_of_smog', 'chain'), victim, { spell: instance.id }, `${instance.id}_chain`),
                ];
            };

export const choices: NonNullable<MtgCardDef['choices']> = {
                toss: {
                    name: 'Chain of Smog: discard two cards',
                    validateAnswer: (state, choice, answer, chooserId) => {
                        const a = (answer as { discard?: unknown })?.discard;
                        const n = Math.min(choice.counters!.n as number, (state.fields.hand[chooserId] || []).length);
                        if (!Array.isArray(a) || a.length !== n || new Set(a).size !== a.length
                            || (a as unknown[]).some(id => typeof id !== 'string' || !(state.fields.hand[chooserId] || []).some(c => c.id === id))) {
                            return `Answer must be { discard: [${n} distinct card id(s) from your hand] }.`;
                        }
                        return true;
                    },
                    // `{discard: [n distinct hand ids]}` is a multi-element-array shape the
                    // generic soup never brews, so without this hook the discarding seat
                    // is offered ZERO legal SUBMIT_CHOICE answers and a seat-only client
                    // hard-stalls. Enumerate the combination space C(hand, n) lex-first,
                    // bounded; each candidate validateAnswer accepts.
                    enumerateAnswers: (state, choice, chooserId) => {
                        const hand = (state.fields.hand[chooserId] || []).map(c => c.id);
                        const n = Math.min(choice.counters!.n as number, hand.length);
                        return enumerateIdCombinations(hand, n).map(discard => ({ discard }));
                    },
                    resolveChoice: (_state, _choice, answer, chooserId) =>
                        ((answer as { discard: string[] }).discard).map(id =>
                            ({ type: 'DISCARD_CARD', payload: { playerId: chooserId, cardId: id } } as GameAction)),
                },
                chain: {
                    name: 'Chain of Smog: copy the spell at a new target?',
                    validateAnswer: (state, _choice, answer) => {
                        const a = answer as { copy?: unknown; target?: unknown };
                        if (a?.copy === false) return true;
                        if (a?.copy === true) {
                            return typeof a.target === 'string' && state.players.includes(a.target)
                                ? true : 'Copy needs { target: <player id> }.';
                        }
                        return 'Answer must be { copy: boolean, target? }.';
                    },
                    // `{copy: false}` / `{copy: true, target: <player>}` — the `copy` bool
                    // key is not among the generic soup's yes/no families, so without this
                    // hook the seat is offered ZERO legal SUBMIT_CHOICE answers and a seat-
                    // only client hard-stalls. Enumerate the decline arm plus a copy-at-
                    // each-player arm; each validateAnswer accepts.
                    enumerateAnswers: (state) => {
                        const out: unknown[] = [{ copy: false }];
                        for (const p of state.players) out.push({ copy: true, target: p });
                        return out;
                    },
                    resolveChoice: (state, choice, answer, chooserId) => {
                        const a = answer as { copy: boolean; target?: string };
                        if (!a.copy) return [];
                        const spellId = choice.counters!.spell as string;
                        // The original has resolved to a graveyard — find its
                        // instance anywhere to serve as the copy template.
                        let original: MtgCardInstance | undefined = state.fields.stack.find(c => c.id === spellId);
                        for (const p of state.players) {
                            original = original ?? (state.fields.graveyard[p] || []).find(c => c.id === spellId);
                        }
                        if (!original) return [];
                        const { actions } = mintSpellCopiesOnStack(state, original, chooserId, 1, choice.id, {
                            counterOverrides: { controller: chooserId, targets: a.target! },
                        });
                        return actions;
                    },
                },
            };
