import { MtgCardDef, choiceTemplateId } from '../../types.js';
import { postLibrarySearch, searchAnswerHooks, searchResolutionActions } from '../../utils.js';

export const tinker = {
            id: 'tinker', name: 'Tinker', types: ['sorcery'], manaCost: '2U',
            text: 'As an additional cost to cast this spell, sacrifice an artifact. Search your library for an artifact card, put that card onto the battlefield, then shuffle.',
            additionalCost: { sacrifice: { type: 'artifact', count: 1 } },
            resolveEffect: (state, instance, controllerId, _targets) =>
                postLibrarySearch(state, choiceTemplateId('tinker', 'search'), controllerId, { source: (instance.counters?.source as string | undefined) ?? instance.id }, instance.id),
            choices: {
                search: {
                    name: 'Tinker: search your library for an artifact',
                    ...searchAnswerHooks(() => ({ restricted: true, matches: (b) => b.types.includes('artifact') })),
                    resolveChoice: (state, _choice, answer, chooserId) =>
                        searchResolutionActions(state, chooserId, (answer as { cardId: string | null }).cardId, { toField: 'battlefield' }),
                },
            },
        } satisfies MtgCardDef;
