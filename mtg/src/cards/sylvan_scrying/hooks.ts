/** Bespoke hooks for sylvan_scrying (data half in card.json) — the
 *  expedition_map land-to-hand search, as a sorcery. */
import { MtgCardDef, choiceTemplateId } from '../../types.js';
import { postLibrarySearch, searchAnswerHooks, searchResolutionActions } from '../../utils.js';

export const resolveEffect: NonNullable<MtgCardDef['resolveEffect']> = (state, instance, controllerId, _targets) =>
    postLibrarySearch(state, choiceTemplateId('sylvan_scrying', 'search'), controllerId, {}, instance.id);

export const choices: NonNullable<MtgCardDef['choices']> = {
    search: {
        name: 'Sylvan Scrying: search for a land',
        ...searchAnswerHooks(() => ({
            restricted: true, matches: (b) => b.types.includes('land'),
        })),
        resolveChoice: (state, _choice, answer, chooserId) =>
            searchResolutionActions(state, chooserId, (answer as { cardId: string | null }).cardId, { toField: 'hand', revealToAll: true }),
    },
};
