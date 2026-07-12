import { MtgCardDef, choiceTemplateId } from '../../types.js';
import { postLibrarySearch, searchAnswerHooks, searchResolutionActions } from '../../utils.js';

export const demonic_tutor = {
            id: 'demonic_tutor', name: 'Demonic Tutor', types: ['sorcery'], manaCost: '1B',
            text: 'Search your library for a card, put that card into your hand, then shuffle.',
            resolveEffect: (state, instance, controllerId, _targets) =>
                postLibrarySearch(state, choiceTemplateId('demonic_tutor', 'search'), controllerId, { source: (instance.counters?.source as string | undefined) ?? instance.id }, instance.id),
            choices: {
                search: {
                    name: 'Demonic Tutor: search your library for a card',
                    // UNRESTRICTED search — may only fail on an empty library.
                    ...searchAnswerHooks(() => ({ restricted: false, matches: () => true })),
                    resolveChoice: (state, _choice, answer, chooserId) =>
                        searchResolutionActions(state, chooserId, (answer as { cardId: string | null }).cardId, { toField: 'hand' }),
                },
            },
        } satisfies MtgCardDef;
