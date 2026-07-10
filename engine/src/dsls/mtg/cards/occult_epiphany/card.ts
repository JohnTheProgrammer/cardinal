import { getCardBehavior } from '../../../../engine/index.js';
import { GameAction } from '../../../../engine/types.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, choiceTemplateId } from '../../types.js';
import { enumerateIdCombinations, mintCreatureTokens, postChoice } from '../../utils.js';

/** Occult Epiphany — draw X, discard X, then Spirits per card TYPE
         *  among the discard batch (types counted at choice resolution). */
export const occult_epiphany = {
            id: 'occult_epiphany', name: 'Occult Epiphany', types: ['instant'], manaCost: 'XU',
            text: 'Draw X cards, then discard X cards. Create a 1/1 white Spirit creature token with flying for each card type among cards discarded this way.',
            resolveEffect: (state, instance, controllerId, _targets) => {
                const x = (instance.counters?.x as number | undefined) ?? 0;
                if (x === 0) return [];
                return [
                    { type: 'DRAW_CARD', payload: { playerId: controllerId, count: x } },
                    ...postChoice(state, choiceTemplateId('occult_epiphany', 'toss'), controllerId, { x }, instance.id),
                ];
            },
            choices: {
                toss: {
                    name: 'Occult Epiphany: discard X cards (a Spirit per card type among them)',
                    validateAnswer: (state, choice, answer, chooserId) => {
                        const a = (answer as { discard?: unknown })?.discard;
                        const need = Math.min(choice.counters!.x as number, (state.fields.hand[chooserId] || []).length);
                        if (!Array.isArray(a) || a.length !== need || new Set(a).size !== a.length
                            || (a as unknown[]).some(id => typeof id !== 'string' || !(state.fields.hand[chooserId] || []).some(c => c.id === id))) {
                            return `Answer must be { discard: [${need} distinct card id(s) from your hand] }.`;
                        }
                        return true;
                    },
                    // `{discard: [X distinct hand ids]}` (X = counters.x, clamped to
                    // hand size) — an id-array the generic soup never brews.
                    enumerateAnswers: (state, choice, chooserId) => {
                        const hand = (state.fields.hand[chooserId] || []).map(c => c.id);
                        const need = Math.min(choice.counters!.x as number, hand.length);
                        return enumerateIdCombinations(hand, need).map(discard => ({ discard }));
                    },
                    resolveChoice: (state, _choice, answer, chooserId) => {
                        const ids = (answer as { discard: string[] }).discard;
                        const types = new Set<string>();
                        for (const id of ids) {
                            const card = (state.fields.hand[chooserId] || []).find(c => c.id === id);
                            if (card) for (const t of getCardBehavior(getMtgDsl(), card).types) types.add(t);
                        }
                        return [
                            ...ids.map(id => ({ type: 'DISCARD_CARD', payload: { playerId: chooserId, cardId: id } } as GameAction)),
                            ...(types.size > 0 ? mintCreatureTokens(state, 'spirit_token_11', chooserId, types.size) : []),
                        ];
                    },
                },
            },
        } satisfies MtgCardDef;
