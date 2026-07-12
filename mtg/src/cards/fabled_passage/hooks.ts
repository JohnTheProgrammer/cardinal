/** Bespoke hooks for fabled_passage — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { getCardBehavior, modifyEntityCounter } from '@cardinal/engine/engine/index.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, choiceTemplateId } from '../../types.js';
import { postLibrarySearch, searchAnswerHooks, searchResolutionActions } from '../../utils.js';

export const abilities: NonNullable<MtgCardDef['abilities']> = {
                fetch: {
                    name: 'Fabled Passage: fetch', tapCost: true, sacrificeSourceCost: true,
                    resolveEffect: (state, instance, controllerId, _targets) =>
                        postLibrarySearch(state, choiceTemplateId('fabled_passage', 'search'), controllerId, { source: (instance.counters?.source as string | undefined) ?? instance.id }, instance.id),
                },
            };

export const choices: NonNullable<MtgCardDef['choices']> = {
                search: {
                    name: 'Search your library for a basic land card',
                    ...searchAnswerHooks(() => ({
                        restricted: true,
                        matches: (b) => b.types.includes('land') && (b.supertypes ?? []).includes('Basic'),
                    })),
                    resolveChoice: (state, _choice, answer, chooserId) => {
                        const cardId = (answer as { cardId: string | null }).cardId;
                        const actions = searchResolutionActions(state, chooserId, cardId, { toField: 'battlefield', tapped: true });
                        // "…if you control four or more lands": counted AFTER
                        // entry — the fetched land is the Nth (pre-move count
                        // + 1, this snapshot).
                        const lands = (state.fields.battlefield[chooserId] || [])
                            .filter(c => getCardBehavior(getMtgDsl(), c).types.includes('land')).length;
                        if (cardId && lands + 1 >= 4) {
                            actions.push(modifyEntityCounter({ entityId: cardId, counterKey: 'tapped', operation: 'set', value: false }));
                        }
                        return actions;
                    },
                },
            };
