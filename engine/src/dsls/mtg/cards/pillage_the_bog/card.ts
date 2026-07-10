import { concealEntity, getCardBehavior, revealEntity, shuffleField as shuffleFieldAction } from '../../../../engine/index.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, choiceTemplateId } from '../../types.js';
import { postChoice } from '../../utils.js';
import { moveEntity } from '../../writes.js';

/** Pillage the Bog — dig 2×lands, take one, bottom the rest in a RANDOM
         *  order (the bottomed cards are shuffled among themselves — the Shelldock
         *  Isle `shuffleFieldAction` precedent). Plot {1}{B}{G} (exile from hand,
         *  cast free on a later turn). */
export const pillage_the_bog = {
            id: 'pillage_the_bog', name: 'Pillage the Bog', types: ['sorcery'], manaCost: 'BG',
            text: 'Look at the top X cards of your library, where X is twice the number of lands you control. Put one of them into your hand and the rest on the bottom of your library in a random order.\nPlot {1}{B}{G}',
            plot: { cost: '1BG' },
            resolveEffect: (state, instance, controllerId) => {
                const deck = state.fields.deck[controllerId] || [];
                if (deck.length === 0) return [];
                const lands = (state.fields.battlefield[controllerId] || []).filter(c => getCardBehavior(getMtgDsl(), c).types.includes('land')).length;
                const x = Math.min(2 * lands, deck.length);
                if (x <= 0) return [];
                const looked = deck.slice(0, x).map(c => c.id);
                if (x === 1) return [moveEntity({ entityId: looked[0]!, toField: 'hand', toPlayerId: controllerId })];
                return [
                    revealEntity({ field: 'deck', fieldPlayerId: controllerId, index: 0, amount: x, toPlayers: [controllerId] }),
                    ...postChoice(state, choiceTemplateId('pillage_the_bog', 'delve'), controllerId, { looked: looked.join(',') }, instance.id),
                ];
            },
            choices: {
                delve: {
                    name: 'Pillage the Bog: put one of the looked-at cards into your hand (the rest go to the bottom)',
                    validateAnswer: (_state, choice, answer) => {
                        const looked = (choice.counters!.looked as string).split(',');
                        return looked.includes((answer as { toHand?: unknown })?.toHand as string)
                            ? true : 'Answer must be { toHand: <id of one of the looked-at cards> }.';
                    },
                    enumerateAnswers: (_state, choice) =>
                        (choice.counters!.looked as string).split(',').map(id => ({ toHand: id })),
                    resolveChoice: (_state, choice, answer, chooserId) => {
                        const looked = (choice.counters!.looked as string).split(',');
                        const toHand = (answer as { toHand: string }).toHand;
                        const bottomed = looked.filter(id => id !== toHand);
                        return [
                            moveEntity({ entityId: toHand, toField: 'hand', toPlayerId: chooserId }),
                            // Append (no index) = the bottom of the library, then
                            // shuffle the bottomed cards among themselves for the
                            // "in a random order" clause (seeded subset shuffle).
                            ...bottomed.map(id => moveEntity({ entityId: id, toField: 'deck', toPlayerId: chooserId })),
                            ...(bottomed.length > 1 ? [shuffleFieldAction({ field: 'deck', playerId: chooserId, entityIds: bottomed })] : []),
                            concealEntity({ entityIds: looked }),
                        ];
                    },
                },
            },
        } satisfies MtgCardDef;
