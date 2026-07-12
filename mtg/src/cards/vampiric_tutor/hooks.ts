/** Bespoke hooks for vampiric_tutor — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { MtgCardDef, choiceTemplateId } from '../../types.js';
import { postLibrarySearch, searchAnswerHooks, searchResolutionActions } from '../../utils.js';
import { modifyCounter } from '../../writes.js';

export const resolveEffect: NonNullable<MtgCardDef['resolveEffect']> = (state, instance, controllerId, _targets) => [
                ...postLibrarySearch(state, choiceTemplateId('vampiric_tutor', 'search'), controllerId, { source: (instance.counters?.source as string | undefined) ?? instance.id }, instance.id),
            ];

export const choices: NonNullable<MtgCardDef['choices']> = {
                search: {
                    name: 'Vampiric Tutor: search your library for a card',
                    ...searchAnswerHooks(() => ({ restricted: false, matches: () => true })),
                    resolveChoice: (state, _choice, answer, chooserId) => [
                        ...searchResolutionActions(state, chooserId, (answer as { cardId: string | null }).cardId, { toField: 'deckTop' }),
                        modifyCounter({ counterId: 'health', playerId: chooserId, operation: 'add', value: -2 }),
                    ],
                },
            };
