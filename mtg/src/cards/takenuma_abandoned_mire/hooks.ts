/** Bespoke hooks for takenuma_abandoned_mire (data half in card.json) — the
 *  boseiju/sokenzan channel shape. Mill first, THEN the reclaim pick: the
 *  choice enumerates against the post-mill graveyard, so a just-milled
 *  creature is a legal return. */
import { getCardBehavior } from '@cardinal/engine/engine/index.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, choiceTemplateId } from '../../types.js';
import { postChoice, reduceGeneric } from '../../utils.js';
import { moveEntity } from '../../writes.js';

const eligible = (state: Parameters<NonNullable<MtgCardDef['resolveEffect']>>[0], pid: string) =>
    (state.fields.graveyard[pid] || []).filter(c => {
        const b = getCardBehavior(getMtgDsl(), c);
        return b.types.includes('creature') || b.types.includes('planeswalker');
    });

export const channel: NonNullable<MtgCardDef['channel']> = {
    cost: (state, controllerId) => reduceGeneric('3B',
        (state.fields.battlefield[controllerId] || []).filter(c => {
            const b = getCardBehavior(getMtgDsl(), c);
            return b.types.includes('creature') && (b.supertypes ?? []).includes('Legendary');
        }).length),
    name: 'Takenuma: mill three, return a creature or planeswalker card',
    resolveEffect: (state, instance, controllerId, _targets) => [
        ...(state.fields.deck[controllerId] || []).slice(0, 3).map(c =>
            moveEntity({ entityId: c.id, toField: 'graveyard', toPlayerId: controllerId })),
        ...postChoice(state, choiceTemplateId('takenuma_abandoned_mire', 'reclaim'), controllerId, {},
            (instance.counters?.source as string | undefined) ?? instance.id),
    ],
};

export const choices: NonNullable<MtgCardDef['choices']> = {
    reclaim: {
        name: 'Takenuma: return a creature or planeswalker card to your hand',
        validateAnswer: (state, _choice, answer, chooserId) => {
            const r = (answer as { return?: unknown })?.return;
            const pool = eligible(state, chooserId);
            // Mandatory when able — the empty decline is legal only with an
            // empty pool (the invisible-look acknowledge pattern).
            if (r == null) return pool.length === 0 ? true : 'You must return a creature or planeswalker card.';
            return typeof r === 'string' && pool.some(c => c.id === r)
                ? true : 'Answer must be { return: <creature/planeswalker card in your graveyard> }.';
        },
        enumerateAnswers: (state, _choice, chooserId) => {
            const pool = eligible(state, chooserId);
            return pool.length === 0 ? [{}] : pool.map(c => ({ return: c.id }));
        },
        resolveChoice: (state, _choice, answer, chooserId) => {
            const r = (answer as { return?: string })?.return;
            return r && (state.fields.graveyard[chooserId] || []).some(c => c.id === r)
                ? [moveEntity({ entityId: r, toField: 'hand', toPlayerId: chooserId })] : [];
        },
    },
};
