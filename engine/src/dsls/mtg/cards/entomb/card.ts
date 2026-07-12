import { MtgCardDef, choiceTemplateId } from '../../types.js';
import { postLibrarySearch, searchAnswerHooks, searchResolutionActions } from '../../utils.js';

export const entomb = {
            id: 'entomb', name: 'Entomb', types: ['instant'], manaCost: 'B',
            text: 'Search your library for a card, put that card into your graveyard, then shuffle.',
            resolveEffect: (state, instance, controllerId, _targets) =>
                postLibrarySearch(state, choiceTemplateId('entomb', 'search'), controllerId, { source: (instance.counters?.source as string | undefined) ?? instance.id }, instance.id),
            choices: {
                search: {
                    name: 'Entomb: search your library for a card',
                    ...searchAnswerHooks(() => ({ restricted: false, matches: () => true })),
                    resolveChoice: (state, _choice, answer, chooserId) =>
                        searchResolutionActions(state, chooserId, (answer as { cardId: string | null }).cardId, { toField: 'graveyard' }),
                },
            },
        } satisfies MtgCardDef;
