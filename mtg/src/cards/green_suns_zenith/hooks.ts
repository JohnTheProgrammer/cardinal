/** Bespoke hooks for green_suns_zenith — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { shuffleField as shuffleFieldAction } from '@cardinal/engine/engine/index.js';
import { MtgCardDef, choiceTemplateId } from '../../types.js';
import { cardColors, manaValue, postLibrarySearch, searchAnswerHooks, searchResolutionActions } from '../../utils.js';
import { moveEntity } from '../../writes.js';

export const resolveEffect: NonNullable<MtgCardDef['resolveEffect']> = (state, instance, controllerId, _targets) =>
                postLibrarySearch(state, choiceTemplateId('green_suns_zenith', 'search'), controllerId, {
                    x: (instance.counters?.x as number | undefined) ?? 0,
                    source: (instance.counters?.source as string | undefined) ?? instance.id,
                }, instance.id);

            // The zenith shuffles ITSELF back instead of visiting the graveyard.
export const resolveSpell: NonNullable<MtgCardDef['resolveSpell']> = (_state, instance, controllerId, _targets) => [
                moveEntity({ entityId: instance.id, toField: 'deck', toPlayerId: (instance.owner as string | undefined) ?? controllerId }),
                shuffleFieldAction({ field: 'deck', playerId: (instance.owner as string | undefined) ?? controllerId }),
            ];

export const choices: NonNullable<MtgCardDef['choices']> = {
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
            };
