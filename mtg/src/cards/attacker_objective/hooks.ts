/** attacker_objective — a token entering "tapped and attacking" chooses its
 *  objective (CR 508.4a: the controller picks the player, planeswalker, or
 *  battle it attacks as it's put onto the battlefield). Posted by the
 *  mintCreatureTokens chokepoint whenever an attacking token enters while a
 *  non-player objective exists (Adeline; any future attacking-token card
 *  inherits it for free). Answer: { target: '' } = the defending player. */
import { findEntity, getCardBehavior, modifyEntityCounter } from '@cardinal/engine/engine/index.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';

const objectives = (
    state: Parameters<NonNullable<MtgCardDef['validateAnswer']>>[0],
    chooserId: string
): { id: string; name: string }[] => {
    const defender = state.players.find(p => p !== chooserId);
    const out: { id: string; name: string }[] = [];
    for (const perm of (defender ? state.fields.battlefield[defender] ?? [] : [])) {
        const b = getCardBehavior(getMtgDsl(), perm);
        if (b.types.includes('planeswalker')) out.push({ id: perm.id, name: perm.name ?? perm.id });
    }
    // Battles are the ATTACKER's own (CR 310 — the protector defends them).
    for (const perm of state.fields.battlefield[chooserId] ?? []) {
        const b = getCardBehavior(getMtgDsl(), perm);
        if (b.types.includes('battle')) out.push({ id: perm.id, name: perm.name ?? perm.id });
    }
    return out;
};

export const validateAnswer: NonNullable<MtgCardDef['validateAnswer']> = (state, _choice, answer, chooserId) => {
    const t = (answer as { target?: unknown })?.target;
    if (t === '') return true; // the defending player
    return typeof t === 'string' && objectives(state, chooserId).some(o => o.id === t)
        ? true : "Answer must be { target: '' } (the player) or a defending planeswalker / your battle.";
};

export const enumerateAnswers: NonNullable<MtgCardDef['enumerateAnswers']> = (state, _choice, chooserId) =>
    [{ target: '' }, ...objectives(state, chooserId).map(o => ({ target: o.id }))];

export const resolveChoice: NonNullable<MtgCardDef['resolveChoice']> = (state, choice, answer, _chooserId) => {
    const token = choice.counters!.token as string;
    const t = (answer as { target: string }).target;
    if (findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, token)?.fieldName !== 'battlefield') return [];
    if (t !== '' && findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, t)?.fieldName !== 'battlefield') return [];
    return [modifyEntityCounter({ entityId: token, counterKey: 'attackTarget', operation: 'set', value: t })];
};
