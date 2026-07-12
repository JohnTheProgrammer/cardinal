/** Bespoke hooks for expedition_map — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { MtgCardDef, choiceTemplateId } from '../../types.js';
import { postLibrarySearch, searchAnswerHooks, searchResolutionActions } from '../../utils.js';

export const abilities: NonNullable<MtgCardDef['abilities']> = {
                chart: {
                    name: 'Expedition Map: tutor a land', manaCost: '2', tapCost: true, sacrificeSourceCost: true,
                    resolveEffect: (state, instance, controllerId, _targets) =>
                        postLibrarySearch(state, choiceTemplateId('expedition_map', 'search'), controllerId, { source: (instance.counters?.source as string | undefined) ?? instance.id }, instance.id),
                },
            };

export const choices: NonNullable<MtgCardDef['choices']> = {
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
            };
