/** Bespoke hooks for narset_parter_of_veils — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { concealEntity, getCardBehavior, revealEntity, shuffleField as shuffleFieldAction } from '@cardinal/engine/engine/index.js';
import { GameAction } from '@cardinal/engine/engine/types.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, choiceTemplateId } from '../../types.js';
import { postChoice } from '../../utils.js';
import { moveEntity } from '../../writes.js';

export const abilities: NonNullable<MtgCardDef['abilities']> = {
                part_veils: {
                    name: 'Narset −2: dig four for a noncreature, nonland card', loyaltyCost: -2,
                    resolveEffect: (state, instance, controllerId, _targets) => {
                        const n = Math.min(4, (state.fields.deck[controllerId] || []).length);
                        if (n === 0) return [];
                        return [
                            revealEntity({ field: 'deck', fieldPlayerId: controllerId, index: 0, amount: n, toPlayers: [controllerId] }),
                            ...postChoice(state, choiceTemplateId('narset_parter_of_veils', 'dig'), controllerId, { n }, instance.id),
                        ];
                    },
                },
            };

export const choices: NonNullable<MtgCardDef['choices']> = {
                dig: {
                    name: 'Narset: take a noncreature, nonland card? (or decline)',
                    validateAnswer: (state, choice, answer, chooserId) => {
                        const t = (answer as { card?: unknown })?.card;
                        if (t === null || t === undefined) return true;
                        if (typeof t !== 'string') return 'Answer must be { card: <top-four card id> } or { card: null }.';
                        const n = choice.counters!.n as number;
                        const top = (state.fields.deck[chooserId] || []).slice(0, n);
                        const card = top.find(c => c.id === t);
                        if (!card) return `'${t}' is not among the top ${n}.`;
                        const b = getCardBehavior(getMtgDsl(), card);
                        return b.types.includes('creature') || b.types.includes('land')
                            ? `'${card.name}' is a creature or land.` : true;
                    },
                    resolveChoice: (state, choice, answer, chooserId) => {
                        const t = (answer as { card?: string | null }).card;
                        const n = choice.counters!.n as number;
                        const top = (state.fields.deck[chooserId] || []).slice(0, n);
                        const actions: GameAction[] = [];
                        if (t) {
                            // "You may REVEAL … and put it into your hand."
                            actions.push(revealEntity({ entityIds: [t], toPlayers: 'all' }));
                            actions.push(moveEntity({ entityId: t, toField: 'hand', toPlayerId: chooserId }));
                            // The public reveal is momentary — the card then sits
                            // in (private) hand, so retract it or it stays known
                            // to every player forever (a standing leak).
                            actions.push(concealEntity({ entityIds: [t] }));
                        }
                        const rest: string[] = [];
                        for (const c of top) {
                            if (c.id === t) continue;
                            rest.push(c.id);
                            actions.push(concealEntity({ entityIds: [c.id] }));
                            actions.push(moveEntity({ entityId: c.id, toField: 'deck', toPlayerId: chooserId }));
                        }
                        // "…on the bottom of your library IN A RANDOM ORDER":
                        // seeded subset shuffle over just the bottomed cards.
                        if (rest.length > 1) {
                            actions.push(shuffleFieldAction({ field: 'deck', playerId: chooserId, entityIds: rest }));
                        }
                        return actions;
                    },
                },
            };
