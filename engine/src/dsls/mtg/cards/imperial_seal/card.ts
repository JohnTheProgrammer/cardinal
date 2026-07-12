import { MtgCardDef, choiceTemplateId } from '../../types.js';
import { postLibrarySearch, searchAnswerHooks, searchResolutionActions } from '../../utils.js';
import { modifyCounter } from '../../writes.js';

export const imperial_seal = {
            id: 'imperial_seal', name: 'Imperial Seal', types: ['sorcery'], manaCost: 'B',
            text: 'Search your library for a card, then shuffle and put that card on top of it. You lose 2 life.',
            resolveEffect: (state, instance, controllerId, _targets) =>
                postLibrarySearch(state, choiceTemplateId('imperial_seal', 'search'), controllerId, { source: (instance.counters?.source as string | undefined) ?? instance.id }, instance.id),
            choices: {
                search: {
                    name: 'Imperial Seal: search your library for a card',
                    ...searchAnswerHooks(() => ({ restricted: false, matches: () => true })),
                    resolveChoice: (state, _choice, answer, chooserId) => [
                        ...searchResolutionActions(state, chooserId, (answer as { cardId: string | null }).cardId, { toField: 'deckTop' }),
                        modifyCounter({ counterId: 'health', playerId: chooserId, operation: 'add', value: -2 }),
                    ],
                },
            },
        } satisfies MtgCardDef;
