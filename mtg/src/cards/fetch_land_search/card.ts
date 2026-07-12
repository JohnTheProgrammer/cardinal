import { MtgCardDef } from '../../types.js';
import { searchAnswerHooks, searchResolutionActions } from '../../utils.js';

/** THE shared fetch search — one behavior, typed params in counters
         *  (subtypes JSON / basicOnly), used by all 12 fetchlands. */
export const fetch_land_search = {
            id: 'fetch_land_search', name: 'Search your library for a land card', types: ['choice'],
            ...searchAnswerHooks((_state, choice) => {
                const subtypes = choice.counters?.subtypes ? JSON.parse(choice.counters.subtypes as string) as string[] : null;
                const basicOnly = choice.counters?.basicOnly === true;
                return {
                    restricted: true,
                    matches: (b) => b.types.includes('land')
                        && (!basicOnly || (b.supertypes ?? []).includes('Basic'))
                        && (!subtypes || (b.subtypes ?? []).some(st => subtypes.includes(st))),
                };
            }),
            resolveChoice: (state, _choice, answer, chooserId) =>
                searchResolutionActions(state, chooserId, (answer as { cardId: string | null }).cardId, { toField: 'battlefield' }),
        } satisfies MtgCardDef;
