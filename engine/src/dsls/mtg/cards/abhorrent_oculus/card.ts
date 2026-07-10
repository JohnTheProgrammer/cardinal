import { findEntity } from '../../../../engine/index.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields, choiceTemplateId } from '../../types.js';
import { expireSourceNotOnBattlefield, manifestDread, manifestFaceDown } from '../../utils.js';
import { moveEntity } from '../../writes.js';

export const abhorrent_oculus = {
            id: 'abhorrent_oculus', name: 'Abhorrent Oculus', types: ['creature'], manaCost: '2U',
            text: 'As an additional cost to cast this spell, exile six cards from your graveyard.\nFlying\nAt the beginning of each opponent\'s upkeep, manifest dread. (Look at the top two cards of your library. Put one onto the battlefield face down as a 2/2 creature and the other into your graveyard. Turn it face up any time for its mana cost if it\'s a creature card.)',
            subtypes: ['Eye'], power: 5, toughness: 5, flying: true,
            additionalCost: { exileFromGraveyard: { count: 6 } },
            triggers: {
                // "At the beginning of each opponent's upkeep" — fires on any
                // upkeep that is NOT the controller's own.
                dread: {
                    on: 'UPKEEP_BEGAN',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller) return [];
                        if (action.payload?.playerId === controller) return [];
                        // `index` disambiguates the choice id AND offsets the
                        // library window (2·index) so batched Oculi each manifest
                        // a distinct pair — see manifestDread's ordinal guard.
                        return manifestDread(state, controller, choiceTemplateId('abhorrent_oculus', 'manifest_dread'), index, index * 2);
                    },
                },
            },
            choices: {
                manifest_dread: {
                    name: 'Manifest dread: put one of the top two cards onto the battlefield face down; the other into your graveyard.',
                    validateAnswer: (_state, choice, answer) => {
                        const pick = (answer as { toBattlefield?: unknown })?.toBattlefield;
                        const a = choice.counters!.topA as string, b = choice.counters!.topB as string;
                        return pick === a || pick === b
                            ? true : 'Answer must be { toBattlefield: <one of the two revealed card ids> }.';
                    },
                    enumerateAnswers: (_state, choice) => [
                        { toBattlefield: choice.counters!.topA }, { toBattlefield: choice.counters!.topB },
                    ],
                    resolveChoice: (state, choice, answer, chooserId) => {
                        const a = choice.counters!.topA as string, b = choice.counters!.topB as string;
                        const toBf = (answer as { toBattlefield: string }).toBattlefield;
                        const toGy = toBf === a ? b : a;
                        const gyCard = (state.fields.deck[chooserId] || []).find(c => c.id === toGy);
                        return [
                            ...manifestFaceDown(toBf, chooserId),
                            moveEntity({ entityId: toGy, toField: 'graveyard', toPlayerId: (gyCard?.owner as string | undefined) ?? chooserId }),
                        ];
                    },
                },
            },
        } satisfies MtgCardDef;
