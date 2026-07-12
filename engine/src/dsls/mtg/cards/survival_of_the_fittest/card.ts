import { MtgCardDef, choiceTemplateId } from '../../types.js';
import { postLibrarySearch, searchAnswerHooks, searchResolutionActions } from '../../utils.js';

export const survival_of_the_fittest = {
            id: 'survival_of_the_fittest', name: 'Survival of the Fittest', types: ['enchantment'], manaCost: '1G',
            text: '{G}, Discard a creature card: Search your library for a creature card, put it into your hand, then shuffle.',
            abilities: {
                evolve: {
                    name: 'Survival of the Fittest: discard a creature, tutor a creature',
                    manaCost: 'G', costComponents: { discard: { count: 1, type: 'creature' } },
                    resolveEffect: (state, instance, _controller, _targets) =>
                        postLibrarySearch(state, choiceTemplateId('survival_of_the_fittest', 'search'),
                            instance.counters!.controller as string, { source: (instance.counters?.source as string | undefined) ?? instance.id }, instance.id),
                },
            },
            choices: {
                search: {
                    name: 'Survival of the Fittest: search for a creature',
                    ...searchAnswerHooks(() => ({
                        restricted: true, matches: (b) => b.types.includes('creature'),
                    })),
                    resolveChoice: (state, _choice, answer, chooserId) =>
                        searchResolutionActions(state, chooserId, (answer as { cardId: string | null }).cardId, { toField: 'hand' }),
                },
            },
        } satisfies MtgCardDef;
