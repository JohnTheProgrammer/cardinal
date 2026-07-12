import { findEntity } from '../../../../engine/index.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields, choiceTemplateId } from '../../types.js';
import { manaValue, mintCreatureTokens, postLibrarySearch, sagaTriggers, searchAnswerHooks, searchResolutionActions } from '../../utils.js';

export const urzas_saga = {
            id: 'urzas_saga', name: "Urza's Saga", types: ['enchantment', 'land'],
            text: 'I — This Saga gains "{T}: Add {C}." II — Gains "{2}, {T}: Create a 0/0 Construct with +1/+1 for each artifact you control." III — Search your library for an artifact card with mana cost {0} or {1}, put it onto the battlefield, then shuffle. Sacrifice after III.',
            subtypes: ['Saga'],
            manaAbilities: {
                c: { produces: 'C', availableIf: (_state, perm) => ((perm.counters?.lore as number | undefined) ?? 0) >= 1 },
            },
            abilities: {
                assemble: {
                    name: "Urza's Saga: make a Construct", manaCost: '2', tapCost: true,
                    activationCondition: (state, source) =>
                        ((source.counters?.lore as number | undefined) ?? 0) >= 2
                            ? true : "Urza's Saga needs chapter II before it can assemble Constructs.",
                    resolveEffect: (state, instance, controllerId, _targets) =>
                        mintCreatureTokens(state, 'construct_token', controllerId, 1),
                },
            },
            triggers: sagaTriggers({
                finalChapter: 3,
                chapters: {
                    1: () => [],
                    2: () => [],
                    3: (state, self, index) => {
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)!.playerId!;
                        return postLibrarySearch(state, choiceTemplateId('urzas_saga', 'relic'), controller, { source: self.id }, index);
                    },
                },
            }),
            choices: {
                relic: {
                    name: "Urza's Saga III: search for a {0}/{1} artifact",
                    ...searchAnswerHooks(() => ({
                        restricted: true,
                        matches: (b) => b.types.includes('artifact') && manaValue(b) <= 1,
                    })),
                    resolveChoice: (state, _choice, answer, chooserId) =>
                        searchResolutionActions(state, chooserId, (answer as { cardId: string | null }).cardId, { toField: 'battlefield' }),
                },
            },
        } satisfies MtgCardDef;
