/** Bespoke hooks for pore_over_the_pages (data half in card.json): draw
 *  three, then ONE compound choice for the untaps (up to two of your tapped
 *  lands) and the discard — the discard pool is post-draw, which is why the
 *  choice posts after the draws in the same resolution. */
import { findEntity, getCardBehavior, modifyEntityCounter } from '@cardinal/engine/engine/index.js';
import { GameAction } from '@cardinal/engine/engine/types.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields, choiceTemplateId } from '../../types.js';
import { enumerateIdCombinations, postChoice } from '../../utils.js';

const tappedLands = (state: Parameters<NonNullable<MtgCardDef['resolveEffect']>>[0], pid: string) =>
    (state.fields.battlefield[pid] || []).filter(c =>
        c.counters?.tapped === true && getCardBehavior(getMtgDsl(), c).types.includes('land'));

export const resolveEffect: NonNullable<MtgCardDef['resolveEffect']> = (state, instance, controllerId, _targets) => [
    { type: 'DRAW_CARD', payload: { playerId: controllerId, count: 3 } },
    ...postChoice(state, choiceTemplateId('pore_over_the_pages', 'study'), controllerId, {}, instance.id),
];

export const choices: NonNullable<MtgCardDef['choices']> = {
    study: {
        name: 'Pore Over the Pages: untap up to two lands and discard a card',
        validateAnswer: (state, _choice, answer, chooserId) => {
            const a = answer as { untap?: unknown; discard?: unknown };
            const u = a?.untap ?? [];
            if (!Array.isArray(u) || u.length > 2 || u.some(x => typeof x !== 'string') || new Set(u).size !== u.length) {
                return 'untap must list up to two of your tapped lands.';
            }
            const pool = tappedLands(state, chooserId);
            if (!(u as string[]).every(id => pool.some(c => c.id === id))) return 'untap must list your tapped lands.';
            const hand = state.fields.hand[chooserId] || [];
            if (hand.length === 0) return a?.discard == null ? true : 'No cards to discard.';
            return typeof a?.discard === 'string' && hand.some(c => c.id === a.discard)
                ? true : 'discard must name a card in your hand.';
        },
        enumerateAnswers: (state, _choice, chooserId) => {
            const lands = tappedLands(state, chooserId).map(c => c.id);
            const untaps: string[][] = [[]];
            for (const id of lands) untaps.push([id]);
            untaps.push(...enumerateIdCombinations(lands, 2, 10));
            const hand = (state.fields.hand[chooserId] || []).map(c => c.id);
            const out: unknown[] = [];
            for (const untap of untaps) {
                if (hand.length === 0) out.push({ untap });
                else for (const discard of hand) out.push({ untap, discard });
            }
            return out.slice(0, 60);
        },
        resolveChoice: (state, _choice, answer, chooserId) => {
            const a = answer as { untap?: string[]; discard?: string };
            const actions: GameAction[] = [];
            for (const id of a.untap ?? []) {
                if (findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, id)?.fieldName === 'battlefield') {
                    actions.push(modifyEntityCounter({ entityId: id, counterKey: 'tapped', operation: 'set', value: false }));
                }
            }
            if (a.discard && (state.fields.hand[chooserId] || []).some(c => c.id === a.discard)) {
                actions.push({ type: 'DISCARD_CARD', payload: { playerId: chooserId, cardId: a.discard } });
            }
            return actions;
        },
    },
};
