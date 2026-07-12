import { MtgCardDef, choiceTemplateId } from '../../types.js';
import { cardColors, postLibrarySearch, searchAnswerHooks, searchResolutionActions } from '../../utils.js';

export const natural_order = {
            id: 'natural_order', name: 'Natural Order', types: ['sorcery'], manaCost: '2GG',
            text: 'As an additional cost to cast this spell, sacrifice a green creature. Search your library for a green creature card, put it onto the battlefield, then shuffle.',
            additionalCost: { sacrifice: { count: 1, type: 'creature', colors: ['G'] } },
            resolveEffect: (state, instance, controllerId, _targets) =>
                postLibrarySearch(state, choiceTemplateId('natural_order', 'search'), controllerId, { source: (instance.counters?.source as string | undefined) ?? instance.id }, instance.id),
            choices: {
                search: {
                    name: 'Natural Order: search for a green creature',
                    ...searchAnswerHooks(() => ({
                        restricted: true,
                        matches: (b) => b.types.includes('creature') && cardColors(b).includes('G'),
                    })),
                    resolveChoice: (state, _choice, answer, chooserId) =>
                        searchResolutionActions(state, chooserId, (answer as { cardId: string | null }).cardId, { toField: 'battlefield' }),
                },
            },
        } satisfies MtgCardDef;
