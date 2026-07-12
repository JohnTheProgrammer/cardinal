import { shuffleField as shuffleFieldAction } from '../../../../engine/index.js';
import { MtgCardDef, choiceTemplateId } from '../../types.js';
import { cardColors, manaValue, postLibrarySearch, searchAnswerHooks, searchResolutionActions } from '../../utils.js';
import { moveEntity } from '../../writes.js';

export const green_suns_zenith = {
            id: 'green_suns_zenith', name: "Green Sun's Zenith", types: ['sorcery'], manaCost: 'XG',
            text: "Search your library for a green creature card with mana value X or less, put it onto the battlefield, then shuffle. Shuffle Green Sun's Zenith into its owner's library.",
            resolveEffect: (state, instance, controllerId, _targets) =>
                postLibrarySearch(state, choiceTemplateId('green_suns_zenith', 'search'), controllerId, {
                    x: (instance.counters?.x as number | undefined) ?? 0,
                    source: (instance.counters?.source as string | undefined) ?? instance.id,
                }, instance.id),
            // The zenith shuffles ITSELF back instead of visiting the graveyard.
            resolveSpell: (_state, instance, controllerId, _targets) => [
                moveEntity({ entityId: instance.id, toField: 'deck', toPlayerId: (instance.owner as string | undefined) ?? controllerId }),
                shuffleFieldAction({ field: 'deck', playerId: (instance.owner as string | undefined) ?? controllerId }),
            ],
            choices: {
                search: {
                    name: "Green Sun's Zenith: search for a green creature",
                    ...searchAnswerHooks((_state, choice) => ({
                        restricted: true,
                        matches: (b) => b.types.includes('creature')
                            && cardColors(b).includes('G')
                            && manaValue(b) <= (choice.counters!.x as number),
                    })),
                    resolveChoice: (state, _choice, answer, chooserId) =>
                        searchResolutionActions(state, chooserId, (answer as { cardId: string | null }).cardId, { toField: 'battlefield' }),
                },
            },
        } satisfies MtgCardDef;
