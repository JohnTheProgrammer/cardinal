import { concealEntity, getCardBehavior, revealEntity, shuffleField as shuffleFieldAction } from '../../../../engine/index.js';
import { GameAction } from '../../../../engine/types.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, choiceTemplateId } from '../../types.js';
import { postChoice } from '../../utils.js';
import { moveEntity } from '../../writes.js';

export const narset_parter_of_veils = {
            id: 'narset_parter_of_veils', name: 'Narset, Parter of Veils', types: ['planeswalker'], manaCost: '1UU',
            text: "Each opponent can't draw more than one card each turn. −2: Look at the top four cards of your library. You may reveal a noncreature, nonland card from among them and put it into your hand. Put the rest on the bottom of your library in a random order.",
            supertypes: ['Legendary'], subtypes: ['Narset'], loyalty: 5,
            replacements: ['draw_limit'],
            abilities: {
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
            },
            choices: {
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
            },
        } satisfies MtgCardDef;
