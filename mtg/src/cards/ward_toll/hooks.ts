/** ward_toll — the discard arm of THE WARD PATTERN (wardChallenges in
 *  utils.ts). ward_ransom is a pay-mana/life confirm; this one demands a
 *  hand-card pick ("Ward — Discard a card", Graveyard Trespasser), so it is
 *  its own template with a pick-shaped answer: { discard: [ids] } pays,
 *  {} declines and the stack object is countered. */
import { removeEntity } from '@cardinal/engine/engine/index.js';
import { GameAction } from '@cardinal/engine/engine/types.js';
import { MtgCardDef } from '../../types.js';
import { enumerateIdCombinations } from '../../utils.js';

export const validateAnswer: NonNullable<MtgCardDef['validateAnswer']> = (state, choice, answer, chooserId) => {
    const d = (answer as { discard?: unknown })?.discard;
    if (d == null) return true; // decline — the object is countered
    const need = (choice.counters?.amount as number | undefined) ?? 1;
    const hand = state.fields.hand[chooserId] || [];
    if (!Array.isArray(d) || d.some(x => typeof x !== 'string') || new Set(d).size !== d.length
        || d.length !== need) return `Pay the ward by discarding exactly ${need} card(s), or answer {} to decline.`;
    return (d as string[]).every(id => hand.some(c => c.id === id)) ? true : 'Every discard must be in your hand.';
};

export const enumerateAnswers: NonNullable<MtgCardDef['enumerateAnswers']> = (state, choice, chooserId) => {
    const need = (choice.counters?.amount as number | undefined) ?? 1;
    const ids = (state.fields.hand[chooserId] || []).map(c => c.id);
    const out: unknown[] = [{}];
    if (ids.length >= need) for (const combo of enumerateIdCombinations(ids, need, 25)) out.push({ discard: combo });
    return out;
};

export const resolveChoice: NonNullable<MtgCardDef['resolveChoice']> = (state, choice, answer, chooserId) => {
    const d = (answer as { discard?: string[] })?.discard;
    if (d && d.length > 0) {
        // DISCARD_CARD both moves the card and IS the semantic discard event.
        return d.map(id => ({ type: 'DISCARD_CARD', payload: { playerId: chooserId, cardId: id } } as GameAction));
    }
    const stackObject = choice.counters!.stackObject as string;
    if (choice.counters!.kind === 'spell') {
        return [{ type: 'SPELL_COUNTERED', payload: { targetId: stackObject } }];
    }
    return state.fields.stack.some(c => c.id === stackObject)
        ? [removeEntity({ entityId: stackObject })] : [];
};
