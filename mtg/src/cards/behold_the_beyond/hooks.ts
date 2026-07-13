/** Bespoke hooks for behold_the_beyond (data half in card.json): discard the
 *  hand in-resolve, then a multi-pick search (the ugin tutor id-array shape
 *  over an unrestricted "any three cards" — exactly min(3, library), so no
 *  fail-to-find arm). Conceal + shuffle mirror searchResolutionActions. */
import { concealEntity, shuffleField } from '@cardinal/engine/engine/index.js';
import { GameAction } from '@cardinal/engine/engine/types.js';
import { MtgCardDef, choiceTemplateId } from '../../types.js';
import { enumerateIdCombinations, postLibrarySearch } from '../../utils.js';
import { moveEntity } from '../../writes.js';

export const resolveEffect: NonNullable<MtgCardDef['resolveEffect']> = (state, instance, controllerId, _targets) => [
    ...(state.fields.hand[controllerId] || []).map(c =>
        ({ type: 'DISCARD_CARD', payload: { playerId: controllerId, cardId: c.id } } as GameAction)),
    ...((state.fields.deck[controllerId] || []).length > 0
        ? postLibrarySearch(state, choiceTemplateId('behold_the_beyond', 'search'), controllerId, {}, instance.id)
        : []),
];

export const choices: NonNullable<MtgCardDef['choices']> = {
    search: {
        name: 'Behold the Beyond: put three cards from your library into your hand',
        validateAnswer: (state, _choice, answer, chooserId) => {
            const ids = (answer as { cardIds?: unknown })?.cardIds;
            const deck = state.fields.deck[chooserId] || [];
            const need = Math.min(3, deck.length);
            if (!Array.isArray(ids) || ids.some(x => typeof x !== 'string') || new Set(ids).size !== ids.length
                || ids.length !== need) return `Answer must be { cardIds: <exactly ${need} library card ids> }.`;
            return (ids as string[]).every(id => deck.some(c => c.id === id))
                ? true : 'Every card must be in your library.';
        },
        enumerateAnswers: (state, _choice, chooserId) => {
            const ids = (state.fields.deck[chooserId] || []).map(c => c.id);
            return enumerateIdCombinations(ids, Math.min(3, ids.length), 40).map(cardIds => ({ cardIds }));
        },
        resolveChoice: (state, _choice, answer, chooserId) => {
            const ids = (answer as { cardIds: string[] }).cardIds
                .filter(id => (state.fields.deck[chooserId] || []).some(c => c.id === id));
            const deckIds = (state.fields.deck[chooserId] || []).map(c => c.id);
            return [
                ...ids.map(id => moveEntity({ entityId: id, toField: 'hand', toPlayerId: chooserId })),
                // The searcher saw the order — conceal what stays, then shuffle.
                ...(deckIds.filter(id => !ids.includes(id)).length > 0
                    ? [concealEntity({ entityIds: deckIds.filter(id => !ids.includes(id)) })] : []),
                shuffleField({ field: 'deck', playerId: chooserId }),
            ];
        },
    },
};
