/** window_cast — THE during-resolution free-cast pick (CR: "you may cast
 *  … without paying its mana cost" happens while the granting effect
 *  resolves, or not at all — cascade, Etali, Emergent Ultimatum). The
 *  choice carries the remaining exiled set; picking a card CASTS it
 *  immediately (windowCastActions — targets ride the answer) and re-posts
 *  the pick over the remainder ("in any order"); the empty answer stops —
 *  every remaining card is declined and stays dead in exile. */
import { getCardBehavior, findEntity } from '@cardinal/engine/engine/index.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { cardColors, enumerateWindowCasts, parseCost, postChoice, targetingRestrictionError, windowCastActions } from '../../utils.js';

export const enumerateAnswers: NonNullable<MtgCardDef['enumerateAnswers']> = (state, choice, chooserId) => {
    const ids = ((choice.counters!.cards as string) || '').split(',').filter(Boolean);
    return [{}, ...enumerateWindowCasts(state, chooserId, ids)];
};

export const validateAnswer: NonNullable<MtgCardDef['validateAnswer']> = (state, choice, answer, chooserId) => {
    const a = answer as { card?: unknown; targets?: unknown };
    if (a?.card == null) return true; // decline the rest
    if (typeof a.card !== 'string') return 'Answer must be { card: <exiled card id>, targets?: string[] } or {}.';
    const ids = ((choice.counters!.cards as string) || '').split(',').filter(Boolean);
    if (!ids.includes(a.card)) return `'${a.card}' is not among the castable exiled cards.`;
    const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, a.card);
    if (!loc || loc.fieldName !== 'exile') return `'${a.card}' is no longer in exile.`;
    const b = getCardBehavior(getMtgDsl(), loc.entity as MtgCardInstance);
    if (!b.validateCast) return `'${(loc.entity as MtgCardInstance).name}' is not a castable spell.`;
    const targets = (a.targets ?? []) as string[];
    if (!Array.isArray(targets) || targets.some(t => typeof t !== 'string')) return 'targets must be string[].';
    if (b.targetArity) {
        const { min, max } = b.targetArity;
        if (min !== undefined && targets.length < min) return `Requires at least ${min} target(s).`;
        if (typeof max === 'number' && targets.length > max) return `Takes at most ${max} target(s).`;
    }
    if (b.validateTargets) {
        const r = b.validateTargets(state, targets, chooserId, { id: a.card });
        if (r !== true) return r;
        const restricted = targetingRestrictionError(state, targets, chooserId, cardColors(b), b.types);
        if (restricted) return restricted;
    }
    return true;
};

export const resolveChoice: NonNullable<MtgCardDef['resolveChoice']> = (state, choice, answer, chooserId) => {
    const a = answer as { card?: string; targets?: string[] };
    if (!a.card) return []; // declined — the window closes for the whole set
    const ids = ((choice.counters!.cards as string) || '').split(',').filter(Boolean);
    const rest = ids.filter(id => id !== a.card
        && findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, id)?.fieldName === 'exile');
    const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, a.card);
    const b = loc ? getCardBehavior(getMtgDsl(), loc.entity as MtgCardInstance) : undefined;
    const hasX = b ? (parseCost(b.manaCost ?? '').x ?? 0) > 0 : false;
    return [
        ...windowCastActions(state, chooserId, a.card, {
            targets: a.targets ?? [], ...(hasX ? { x: 0 } : {}),
        }),
        // "In any order": the remainder re-posts (a fresh pick, fresh state).
        ...(rest.length > 0
            ? postChoice(state, 'window_cast', chooserId, { cards: rest.join(',') }, `${choice.id}_next`)
            : []),
    ];
};
