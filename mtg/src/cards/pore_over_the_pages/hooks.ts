/** Bespoke hooks for pore_over_the_pages (data half in card.json): draw
 *  three, then TWO chained exact picks — untap up to two lands, then discard
 *  a card. Batch 13 lesson: the old single compound {untap, discard} choice
 *  cross-multiplied into 100+ answers and the enumeration cap silently
 *  dropped every two-land untap arm — the UI could never offer them. Chained
 *  single-purpose picks enumerate EXACTLY and each gets a proper widget. */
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
    // The untap pick posts even with zero tapped lands ("up to two" — the
    // empty answer is the legal floor) so the discard leg always follows.
    ...postChoice(state, choiceTemplateId('pore_over_the_pages', 'untap'), controllerId, {}, instance.id),
];

export const choices: NonNullable<MtgCardDef['choices']> = {
    untap: {
        name: 'Pore Over the Pages: untap up to two lands',
        validateAnswer: (state, _choice, answer, chooserId) => {
            const u = (answer as { untap?: unknown })?.untap ?? [];
            if (!Array.isArray(u) || u.length > 2 || u.some(x => typeof x !== 'string') || new Set(u).size !== u.length) {
                return 'Answer must be { untap: <up to two of your tapped lands> }.';
            }
            const pool = tappedLands(state, chooserId);
            return (u as string[]).every(id => pool.some(c => c.id === id))
                ? true : 'Every pick must be a tapped land you control.';
        },
        enumerateAnswers: (state, _choice, chooserId) => {
            const ids = tappedLands(state, chooserId).map(c => c.id);
            return [
                { untap: [] as string[] },
                ...ids.map(id => ({ untap: [id] })),
                ...enumerateIdCombinations(ids, 2, 40).map(untap => ({ untap })),
            ];
        },
        resolveChoice: (state, choice, answer, chooserId) => {
            const actions: GameAction[] = [];
            for (const id of ((answer as { untap?: string[] })?.untap ?? [])) {
                if (findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, id)?.fieldName === 'battlefield') {
                    actions.push(modifyEntityCounter({ entityId: id, counterKey: 'tapped', operation: 'set', value: false }));
                }
            }
            actions.push(...postChoice(state, choiceTemplateId('pore_over_the_pages', 'toss'), chooserId, {}, `${choice.id}_toss`));
            return actions;
        },
    },
    toss: {
        name: 'Pore Over the Pages: discard a card',
        validateAnswer: (state, _choice, answer, chooserId) => {
            const d = (answer as { discard?: unknown })?.discard;
            const hand = state.fields.hand[chooserId] || [];
            if (d == null) return hand.length === 0 ? true : 'You must discard a card.';
            return typeof d === 'string' && hand.some(c => c.id === d)
                ? true : 'Answer must be { discard: <a card in your hand> }.';
        },
        enumerateAnswers: (state, _choice, chooserId) => {
            const hand = state.fields.hand[chooserId] || [];
            return hand.length === 0 ? [{}] : hand.map(c => ({ discard: c.id }));
        },
        resolveChoice: (state, _choice, answer, chooserId) => {
            const d = (answer as { discard?: string })?.discard;
            return d && (state.fields.hand[chooserId] || []).some(c => c.id === d)
                ? [{ type: 'DISCARD_CARD', payload: { playerId: chooserId, cardId: d } }]
                : [];
        },
    },
};
