import { MtgCardDef, choiceTemplateId } from '../../types.js';
import { gainControl, postLibrarySearch, searchAnswerHooks, searchResolutionActions } from '../../utils.js';

export const wishclaw_talisman = {
            id: 'wishclaw_talisman', name: 'Wishclaw Talisman', types: ['artifact'], manaCost: '1B',
            text: 'This artifact enters with three wish counters on it. {1}, {T}, Remove a wish counter from this artifact: Search your library for a card, put it into your hand, then shuffle. An opponent gains control of this artifact. Activate only during your turn.',
            counters: { wish: 3 },
            abilities: {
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
            },
            choices: {
                search: {
                    name: 'Wishclaw Talisman: search your library for a card',
                    ...searchAnswerHooks(() => ({ restricted: false, matches: () => true })),
                    resolveChoice: (state, _choice, answer, chooserId) =>
                        searchResolutionActions(state, chooserId, (answer as { cardId: string | null }).cardId, { toField: 'hand' }),
                },
            },
        } satisfies MtgCardDef;
