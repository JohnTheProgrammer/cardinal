import { findEntity, getCardBehavior, modifyEntityCounter } from '../../../../engine/index.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields, choiceTemplateId } from '../../types.js';
import { booleanAnswers, enumerateIdCombinations, expireSourceNotOnBattlefield, mintCreatureTokens, postChoice } from '../../utils.js';
import { moveEntity } from '../../writes.js';

/** Currency Converter — a discard-fed exiled-with engine. Its DISCARD_CARD
         *  trigger (the first proven "whenever you discard" trigger) optionally
         *  exiles the just-discarded card with a jailedBy stamp; the {T} ability
         *  cashes one linked card back to its owner's graveyard for a Treasure
         *  (land) or a 2/2 Rogue (nonland). */
export const currency_converter = {
            id: 'currency_converter', name: 'Currency Converter', types: ['artifact'], manaCost: '1',
            text: 'Whenever you discard a card, you may exile that card from your graveyard.\n{2}, {T}: Draw a card, then discard a card.\n{T}: Put a card exiled with this artifact into its owner\'s graveyard. If it\'s a land card, create a Treasure token. If it\'s a nonland card, create a 2/2 black Rogue creature token.',
            triggers: {
                salvage: {
                    on: 'DISCARD_CARD',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller || action.payload?.playerId !== controller) return [];
                        const cardId = action.payload?.cardId as string | undefined;
                        if (!cardId) return [];
                        // "that card from your graveyard" — only if it landed there.
                        if (!(state.fields.graveyard[controller] || []).some(c => c.id === cardId)) return [];
                        return postChoice(state, choiceTemplateId('currency_converter', 'bank'), controller, { source: self.id, card: cardId }, index);
                    },
                },
            },
            choices: {
                bank: {
                    name: 'Currency Converter: exile the discarded card from your graveyard?',
                    validateAnswer: (_s, _c, answer) =>
                        typeof (answer as { take?: unknown })?.take === 'boolean' ? true : 'Answer must be { take: boolean }.',
                    enumerateAnswers: booleanAnswers('take'),
                    resolveChoice: (state, choice, answer, chooserId) => {
                        if (!(answer as { take: boolean }).take) return [];
                        const cardId = choice.counters!.card as string;
                        if (!(state.fields.graveyard[chooserId] || []).some(c => c.id === cardId)) return [];
                        return [
                            modifyEntityCounter({ entityId: cardId, counterKey: 'jailedBy', operation: 'set', value: choice.counters!.source as string }),
                            moveEntity({ entityId: cardId, toField: 'exile', toPlayerId: chooserId }),
                        ];
                    },
                },
                toss: {
                    name: 'Currency Converter: discard a card',
                    validateAnswer: (state, _choice, answer, chooserId) => {
                        const d = (answer as { discard?: unknown })?.discard;
                        if (!Array.isArray(d) || d.length !== 1 || typeof d[0] !== 'string') {
                            return 'Answer must be { discard: [<one card id from your hand>] }.';
                        }
                        return (state.fields.hand[chooserId] || []).some(c => c.id === d[0])
                            ? true : `'${d[0]}' is not in your hand.`;
                    },
                    // `{discard: [one hand id]}` — a single-element ARRAY the generic
                    // soup can't brew (it emits scalar `{discard: id}`), so enumerate
                    // one answer per hand card (this choice is posted only after the
                    // draw, so the hand is non-empty).
                    enumerateAnswers: (state, _choice, chooserId) => {
                        const hand = (state.fields.hand[chooserId] || []).map(c => c.id);
                        return enumerateIdCombinations(hand, 1).map(discard => ({ discard }));
                    },
                    resolveChoice: (_state, _choice, answer, chooserId) => [
                        { type: 'DISCARD_CARD', payload: { playerId: chooserId, cardId: (answer as { discard: string[] }).discard[0] } },
                    ],
                },
            },
            abilities: {
                exchange: {
                    name: 'Currency Converter: draw a card, then discard a card',
                    manaCost: '2', tapCost: true,
                    resolveEffect: (state, instance, controllerId, _t) => [
                        { type: 'DRAW_CARD', payload: { playerId: controllerId } },
                        ...postChoice(state, choiceTemplateId('currency_converter', 'toss'), controllerId, {}, instance.id),
                    ],
                },
                cash_out: {
                    name: 'Currency Converter: cash out a card exiled with this artifact',
                    tapCost: true,
                    validateTargets: (state, targets, casterId) => {
                        if (targets.length !== 1) return 'Requires one card exiled with Currency Converter.';
                        // The activating artifact's id is the jail key — find it by controller.
                        const src = (state.fields.battlefield[casterId] || []).find(c => getCardBehavior(getMtgDsl(), c).id === 'currency_converter');
                        const card = (state.fields.exile[casterId] || []).find(c => c.id === targets[0]);
                        return card && src && card.counters?.jailedBy === src.id
                            ? true : `'${targets[0]}' is not a card exiled with your Currency Converter.`;
                    },
                    resolveEffect: (state, instance, controllerId, targets) => {
                        const t = targets[0]!;
                        const card = (state.fields.exile[controllerId] || []).find(c => c.id === t);
                        if (!card) return [];
                        const isLand = getCardBehavior(getMtgDsl(), card).types.includes('land');
                        return [
                            moveEntity({ entityId: t, toField: 'graveyard', toPlayerId: (card.owner as string | undefined) ?? controllerId }),
                            ...mintCreatureTokens(state, isLand ? 'treasure_token' : 'rogue_token', controllerId, 1),
                        ];
                    },
                },
            },
        } satisfies MtgCardDef;
