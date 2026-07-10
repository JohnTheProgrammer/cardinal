import { findEntity, shuffleField as shuffleFieldAction } from '../../../../engine/index.js';
import { GameAction } from '../../../../engine/types.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { expireSourceNotOnBattlefield, mintCreatureTokens } from '../../utils.js';

/** Urza, Lord High Artificer — three parts: an ETB Construct (CDA
         *  token above); a MANA ability whose cost taps ANOTHER artifact
         *  (`tapPermanent`, the first no-{T}-of-self mana cost — Urza is spared
         *  via noTap); and a {5} "shuffle, exile top, play it free this turn"
         *  (shuffleField → IMPULSE_TOP_OF_LIBRARY reads the POST-shuffle top). */
export const urza_lord_high_artificer = {
            id: 'urza_lord_high_artificer', name: 'Urza, Lord High Artificer', types: ['creature'], manaCost: '2UU',
            text: 'When Urza, Lord High Artificer enters, create a 0/0 colorless Construct artifact creature token with "This token gets +1/+1 for each artifact you control."\nTap an untapped artifact you control: Add {U}.\n{5}: Shuffle your library, then exile the top card. Until end of turn, you may play that card without paying its mana cost.',
            supertypes: ['Legendary'], colors: ['U'], subtypes: ['Human', 'Artificer'], power: 1, toughness: 4,
            manaAbilities: {
                artifice: { produces: 'U', noTap: true, tapPermanent: { type: 'artifact' } },
            },
            triggers: {
                etb_construct: {
                    on: 'PERMANENT_ENTERED',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        if ((action.payload?.entityId as string | undefined) !== self.id) return [];
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller) return [];
                        return mintCreatureTokens(state, 'urza_construct_token', controller, 1, { uniq: index });
                    },
                },
            },
            abilities: {
                gamble: {
                    name: 'Urza {5}: shuffle, exile top, play it free this turn',
                    manaCost: '5',
                    resolveEffect: (_state, _instance, controllerId, _targets) => [
                        shuffleFieldAction({ field: 'deck', playerId: controllerId }),
                        { type: 'IMPULSE_TOP_OF_LIBRARY', payload: { playerId: controllerId, free: true } } as GameAction,
                    ],
                },
            },
        } satisfies MtgCardDef;
