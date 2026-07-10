import { concealEntity, getCardBehavior, revealEntity, shuffleField as shuffleFieldAction } from '../../../../engine/index.js';
import { GameAction } from '../../../../engine/types.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, choiceTemplateId } from '../../types.js';
import { postChoice } from '../../utils.js';
import { moveEntity } from '../../writes.js';

export const once_upon_a_time = {
            id: 'once_upon_a_time', name: 'Once Upon a Time', types: ['instant'], manaCost: '1G',
            text: "If this spell is the first spell you've cast this game, you may cast it without paying its mana cost. Look at the top five cards of your library. You may reveal a creature or land card from among them and put it into your hand. Put the rest on the bottom of your library in a random order.",
            alternateCosts: {
                free: {
                    name: 'Free (your first spell this game)', cost: { mana: '0' },
                    available: (state, _card, casterId) =>
                        (state.counters.spells_cast_this_game[casterId!] ?? 0) === 0
                            ? true : 'Only free as your first spell of the game.',
                },
            },
            resolveEffect: (state, instance, controllerId, _t) => {
                const n = Math.min(5, (state.fields.deck[controllerId] || []).length);
                if (n === 0) return [];
                return [
                    revealEntity({ field: 'deck', fieldPlayerId: controllerId, index: 0, amount: n, toPlayers: [controllerId] }),
                    ...postChoice(state, choiceTemplateId('once_upon_a_time', 'dig'), controllerId, { n }, instance.id),
                ];
            },
            choices: {
                dig: {
                    name: 'Once Upon a Time: take a creature or land? (rest to the bottom, random order)',
                    validateAnswer: (state, choice, answer, chooserId) => {
                        const t = (answer as { card?: unknown })?.card;
                        if (t === null || t === undefined) return true;
                        if (typeof t !== 'string') return 'Answer must be { card } or { card: null }.';
                        const n = choice.counters!.n as number;
                        const card = (state.fields.deck[chooserId] || []).slice(0, n).find(c => c.id === t);
                        if (!card) return `'${t}' is not among the top ${n}.`;
                        const b = getCardBehavior(getMtgDsl(), card);
                        return b.types.includes('creature') || b.types.includes('land')
                            ? true : `'${card.name}' is not a creature or land.`;
                    },
                    resolveChoice: (state, choice, answer, chooserId) => {
                        const t = (answer as { card?: string | null }).card;
                        const n = choice.counters!.n as number;
                        const top = (state.fields.deck[chooserId] || []).slice(0, n);
                        const actions: GameAction[] = [];
                        if (t) {
                            actions.push(revealEntity({ entityIds: [t], toPlayers: 'all' }));
                            actions.push(moveEntity({ entityId: t, toField: 'hand', toPlayerId: chooserId }));
                            // The public "taken" reveal is a momentary event — the
                            // card then sits in (private) hand, so retract it or it
                            // stays known to every player forever (a standing leak).
                            actions.push(concealEntity({ entityIds: [t] }));
                        }
                        const rest: string[] = [];
                        for (const c of top) {
                            if (c.id === t) continue;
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
