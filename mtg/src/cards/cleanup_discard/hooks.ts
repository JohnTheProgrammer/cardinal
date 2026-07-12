/** Bespoke hooks for cleanup_discard — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { MtgCardDef } from '../../types.js';
import { enumerateIdCombinations } from '../../utils.js';

export const validateAnswer: NonNullable<MtgCardDef['validateAnswer']> = (state, choice, answer, chooserId) => {
                const discard = (answer as { discard?: unknown })?.discard;
                if (!Array.isArray(discard) || discard.some(id => typeof id !== 'string')) {
                    return 'Answer must be { discard: string[] } (card ids from your hand).';
                }
                const excess = choice.counters?.excess as number;
                if (new Set(discard).size !== discard.length) return 'Duplicate card ids.';
                if (discard.length !== excess) {
                    return `You must discard exactly ${excess} card(s) (chose ${discard.length}).`;
                }
                const hand = state.fields.hand[chooserId] || [];
                for (const id of discard as string[]) {
                    if (!hand.some(c => c.id === id)) return `'${id}' is not in your hand.`;
                }
                return true;
            };

            // The answer is an ARRAY of exactly `excess` distinct hand ids — a shape
            // the generic choice-answer soup never brews (it only emits single-id /
            // null `discard` variants), so without this hook the discarding seat is
            // offered ZERO legal SUBMIT_CHOICE answers and a seat-only client hard-
            // stalls whenever a turn ends over the hand-size limit. The shared
            // enumerateIdCombinations brews C(hand, excess) in lexicographic index
            // order (bounded), every candidate a distinct-id array validateAnswer
            // accepts; the client composes the rest and validateAnswer stays the
            // authority.
export const enumerateAnswers: NonNullable<MtgCardDef['enumerateAnswers']> = (state, choice, chooserId) => {
                const excess = choice.counters?.excess as number;
                const hand = (state.fields.hand[chooserId] || []).map(c => c.id);
                return enumerateIdCombinations(hand, excess).map(discard => ({ discard }));
            };

export const resolveChoice: NonNullable<MtgCardDef['resolveChoice']> = (_state, _choice, answer, chooserId) =>
                ((answer as { discard: string[] }).discard).map(cardId => (
                    { type: 'DISCARD_CARD', payload: { playerId: chooserId, cardId } }
                ));
