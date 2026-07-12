import { MtgCardDef, choiceTemplateId } from '../../types.js';
import { postLibrarySearch, searchAnswerHooks, searchResolutionActions } from '../../utils.js';

export const mystical_tutor = {
            id: 'mystical_tutor', name: 'Mystical Tutor', types: ['instant'], manaCost: 'U',
            text: 'Search your library for an instant or sorcery card, reveal it, then shuffle and put the card on top of your library.',
            resolveEffect: (state, instance, controllerId, _targets) =>
                postLibrarySearch(state, choiceTemplateId('mystical_tutor', 'search'), controllerId, { source: (instance.counters?.source as string | undefined) ?? instance.id }, instance.id),
            choices: {
                search: {
                    name: 'Mystical Tutor: search for an instant or sorcery',
                    ...searchAnswerHooks(() => ({
                        restricted: true,
                        matches: (b) => b.types.includes('instant') || b.types.includes('sorcery'),
                    })),
                    resolveChoice: (state, _choice, answer, chooserId) =>
                        searchResolutionActions(state, chooserId, (answer as { cardId: string | null }).cardId, { toField: 'deckTop', revealToAll: true }),
                },
            },
        } satisfies MtgCardDef;
