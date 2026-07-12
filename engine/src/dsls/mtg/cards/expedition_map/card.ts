import { MtgCardDef, choiceTemplateId } from '../../types.js';
import { postLibrarySearch, searchAnswerHooks, searchResolutionActions } from '../../utils.js';

export const expedition_map = {
            id: 'expedition_map', name: 'Expedition Map', types: ['artifact'], manaCost: '1',
            text: '{2}, {T}, Sacrifice Expedition Map: Search your library for a land card, reveal it, put it into your hand, then shuffle.',
            abilities: {
                chart: {
                    name: 'Expedition Map: tutor a land', manaCost: '2', tapCost: true, sacrificeSourceCost: true,
                    resolveEffect: (state, instance, controllerId, _targets) =>
                        postLibrarySearch(state, choiceTemplateId('expedition_map', 'search'), controllerId, { source: (instance.counters?.source as string | undefined) ?? instance.id }, instance.id),
                },
            },
            choices: {
                search: {
                    name: 'Expedition Map: search for a land',
                    ...searchAnswerHooks(() => ({
                        restricted: true, matches: (b) => b.types.includes('land'),
                    })),
                    resolveChoice: (state, _choice, answer, chooserId) =>
                        // Oracle: "reveal it" — the tutored land is shown to all
                        // (peer tutors Spellseeker/Vibrance pass revealToAll too).
                        searchResolutionActions(state, chooserId, (answer as { cardId: string | null }).cardId, { toField: 'hand', revealToAll: true }),
                },
            },
        } satisfies MtgCardDef;
