/** Bespoke hooks for wishclaw_talisman — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { MtgCardDef, choiceTemplateId } from '../../types.js';
import { gainControl, postLibrarySearch, searchAnswerHooks, searchResolutionActions } from '../../utils.js';

export const abilities: NonNullable<MtgCardDef['abilities']> = {
                wish: {
                    name: 'Wishclaw Talisman: tutor a card, an opponent gains control',
                    manaCost: '1', tapCost: true,
                    costComponents: { removeSourceCounter: { counterKey: 'wish', count: 1 } },
                    activationCondition: (state, _source, controllerId) =>
                        state.turnState.activePlayerId === controllerId ? true : 'Activate only during your turn.',
                    resolveEffect: (state, instance, controllerId, _targets) => {
                        const source = instance.counters!.source as string;
                        const opp = state.players.find(p => p !== controllerId);
                        return [
                            ...postLibrarySearch(state, choiceTemplateId('wishclaw_talisman', 'search'), controllerId, { source }, source),
                            ...(opp ? gainControl(state, source, opp) : []),
                        ];
                    },
                },
            };

export const choices: NonNullable<MtgCardDef['choices']> = {
                search: {
                    name: 'Wishclaw Talisman: search your library for a card',
                    ...searchAnswerHooks(() => ({ restricted: false, matches: () => true })),
                    resolveChoice: (state, _choice, answer, chooserId) =>
                        searchResolutionActions(state, chooserId, (answer as { cardId: string | null }).cardId, { toField: 'hand' }),
                },
            };
