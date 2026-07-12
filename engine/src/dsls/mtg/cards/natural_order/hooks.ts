/** Bespoke hooks for natural_order — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { MtgCardDef, choiceTemplateId } from '../../types.js';
import { cardColors, postLibrarySearch, searchAnswerHooks, searchResolutionActions } from '../../utils.js';

export const resolveEffect: NonNullable<MtgCardDef['resolveEffect']> = (state, instance, controllerId, _targets) =>
                postLibrarySearch(state, choiceTemplateId('natural_order', 'search'), controllerId, { source: (instance.counters?.source as string | undefined) ?? instance.id }, instance.id);

export const choices: NonNullable<MtgCardDef['choices']> = {
                search: {
                    name: 'Natural Order: search for a green creature',
                    ...searchAnswerHooks(() => ({
                        restricted: true,
                        matches: (b) => b.types.includes('creature') && cardColors(b).includes('G'),
                    })),
                    resolveChoice: (state, _choice, answer, chooserId) =>
                        searchResolutionActions(state, chooserId, (answer as { cardId: string | null }).cardId, { toField: 'battlefield' }),
                },
            };
