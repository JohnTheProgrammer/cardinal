/** Bespoke hooks for survival_of_the_fittest — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { MtgCardDef, choiceTemplateId } from '../../types.js';
import { postLibrarySearch, searchAnswerHooks, searchResolutionActions } from '../../utils.js';

export const abilities: NonNullable<MtgCardDef['abilities']> = {
                evolve: {
                    name: 'Survival of the Fittest: discard a creature, tutor a creature',
                    manaCost: 'G', costComponents: { discard: { count: 1, type: 'creature' } },
                    resolveEffect: (state, instance, _controller, _targets) =>
                        postLibrarySearch(state, choiceTemplateId('survival_of_the_fittest', 'search'),
                            instance.counters!.controller as string, { source: (instance.counters?.source as string | undefined) ?? instance.id }, instance.id),
                },
            };

export const choices: NonNullable<MtgCardDef['choices']> = {
                search: {
                    name: 'Survival of the Fittest: search for a creature',
                    ...searchAnswerHooks(() => ({
                        restricted: true, matches: (b) => b.types.includes('creature'),
                    })),
                    resolveChoice: (state, _choice, answer, chooserId) =>
                        searchResolutionActions(state, chooserId, (answer as { cardId: string | null }).cardId, { toField: 'hand' }),
                },
            };
