import { MtgCardDef, choiceTemplateId } from '../../types.js';
import { postLibrarySearch, searchAnswerHooks, searchResolutionActions } from '../../utils.js';
import { modifyCounter } from '../../writes.js';

export const vampiric_tutor = {
            id: 'vampiric_tutor', name: 'Vampiric Tutor', types: ['instant'], manaCost: 'B',
            text: 'Search your library for a card, then shuffle and put that card on top of it. You lose 2 life.',
            resolveEffect: (state, instance, controllerId, _targets) => [
                ...postLibrarySearch(state, choiceTemplateId('vampiric_tutor', 'search'), controllerId, { source: (instance.counters?.source as string | undefined) ?? instance.id }, instance.id),
            ],
            choices: {
                search: {
                    name: 'Vampiric Tutor: search your library for a card',
                    ...searchAnswerHooks(() => ({ restricted: false, matches: () => true })),
                    resolveChoice: (state, _choice, answer, chooserId) => [
                        ...searchResolutionActions(state, chooserId, (answer as { cardId: string | null }).cardId, { toField: 'deckTop' }),
                        modifyCounter({ counterId: 'health', playerId: chooserId, operation: 'add', value: -2 }),
                    ],
                },
            },
        } satisfies MtgCardDef;
