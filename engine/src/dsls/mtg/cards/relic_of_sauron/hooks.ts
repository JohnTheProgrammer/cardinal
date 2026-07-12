/** Bespoke hooks for relic_of_sauron — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { MtgCardDef, choiceTemplateId } from '../../types.js';
import { postChoice } from '../../utils.js';

export const abilities: NonNullable<MtgCardDef['abilities']> = {
                lore: {
                    name: 'Relic of Sauron: draw two, then discard a card',
                    manaCost: '3', tapCost: true,
                    resolveEffect: (state, instance, controllerId, _targets) => {
                        const controller = (instance.counters?.controller as string | undefined) ?? controllerId;
                        return [
                            { type: 'DRAW_CARD', payload: { playerId: controller, count: 2 } },
                            ...postChoice(state, choiceTemplateId('relic_of_sauron', 'toss'), controller, {}, instance.id),
                        ];
                    },
                },
            };

export const choices: NonNullable<MtgCardDef['choices']> = {
                toss: {
                    name: 'Relic of Sauron: discard a card',
                    validateAnswer: (state, _choice, answer, chooserId) => {
                        const t = (answer as { card?: unknown })?.card;
                        if (typeof t !== 'string') return 'Answer must be { card: <hand card id> }.';
                        return (state.fields.hand[chooserId] || []).some(c => c.id === t) ? true : `'${t}' is not in your hand.`;
                    },
                    resolveChoice: (_state, _choice, answer, chooserId) => [
                        { type: 'DISCARD_CARD', payload: { playerId: chooserId, cardId: (answer as { card: string }).card } },
                    ],
                },
            };
