import { concealEntity, modifyEntityCounter, shuffleField as shuffleFieldAction } from '@cardinal/engine/engine/index.js';
import { GameAction } from '@cardinal/engine/engine/types.js';
import { MtgCardDef } from '../../types.js';
import { enterBattlefield, searchAnswerHooks } from '../../utils.js';

/** Path/Erode's ransom search — one shared parameterized template. */
export const path_basic_search = {
            id: 'path_basic_search', name: 'Search for a basic land? (enters tapped; or decline)', types: ['choice'],
            // Offer==accept via the shared search hooks: enumerates each basic
            // land in the library (plus the decline arm) AND validates against
            // that same filter. Having an enumerateAnswers also removes this
            // choice from the generic-answer soup (index.ts), which previously
            // surfaced junk {land:id} buttons and never offered the real basics.
            ...searchAnswerHooks(() => ({
                restricted: true,
                matches: (b) => (b.supertypes ?? []).includes('Basic') && b.types.includes('land'),
            })),
            resolveChoice: (state, _choice, answer, chooserId) => {
                const t = (answer as { cardId?: string | null }).cardId;
                const seen = (state.fields.deck[chooserId] || []).map(c => c.id);
                const actions: GameAction[] = [];
                if (t) {
                    const card = (state.fields.deck[chooserId] || []).find(c => c.id === t)!;
                    actions.push(...enterBattlefield(state, card, chooserId));
                    actions.push(modifyEntityCounter({ entityId: t, counterKey: 'tapped', operation: 'set', value: true }));
                }
                if (seen.length) actions.push(concealEntity({ entityIds: seen.filter(id => id !== t) }));
                actions.push(shuffleFieldAction({ field: 'deck', playerId: chooserId }));
                return actions;
            },
        } satisfies MtgCardDef;
