import { MtgCardDef, choiceTemplateId } from '../../types.js';
import { postChoice } from '../../utils.js';

/** Relic of Sauron — fixed two-mana U/B/R combinations as ability
         *  keys (the Lumberjack idiom) + a draw-two-discard-one outlet. */
export const relic_of_sauron = {
            id: 'relic_of_sauron', name: 'Relic of Sauron', types: ['artifact'], manaCost: '4',
            text: '{T}: Add two mana in any combination of {U}, {B}, and/or {R}.\n{3}, {T}: Draw two cards, then discard a card.',
            manaAbilities: {
                uu: { produces: 'UU' }, ub: { produces: 'UB' }, ur: { produces: 'UR' },
                bb: { produces: 'BB' }, br: { produces: 'BR' }, rr: { produces: 'RR' },
            },
            abilities: {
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
            },
            choices: {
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
            },
        } satisfies MtgCardDef;
