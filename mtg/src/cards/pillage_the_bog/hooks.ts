/** Bespoke hooks for pillage_the_bog — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { concealEntity, getCardBehavior, revealEntity, shuffleField as shuffleFieldAction } from '@cardinal/engine/engine/index.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, choiceTemplateId } from '../../types.js';
import { postChoice } from '../../utils.js';
import { moveEntity } from '../../writes.js';

export const resolveEffect: NonNullable<MtgCardDef['resolveEffect']> = (state, instance, controllerId) => {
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
            };

export const choices: NonNullable<MtgCardDef['choices']> = {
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
            };
