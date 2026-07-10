import { MtgCardDef } from '../../types.js';
import { mintCreatureTokens } from '../../utils.js';
import { landfallTrigger } from '../shared/builders.js';

/** Mole Man — plays lands from the graveyard + a landfall Moloid maker. */
export const mole_man = {
            id: 'mole_man', name: 'Mole Man, Moloid Master', types: ['creature'], manaCost: '2G',
            text: 'You may play lands from your graveyard.\nLandfall — Whenever a land you control enters, create a 1/1 green Minion creature token named Moloid with "Whenever this token attacks, you may mill a card."',
            supertypes: ['Legendary'], subtypes: ['Human', 'Villain'], power: 1, toughness: 1,
            playLandsFromGraveyard: true,
            triggers: {
                // COLLISION-PROOFING (spec §4.1a): this mints the token DIRECTLY
                // in the reflexive handler (michelangelo's spawn trigger shape),
                // so it MUST carry `uniq: index` — two lands entering in one
                // settle batch (Nissa's -8 puts any number of Forests onto the
                // battlefield in a single resolveChoice) would otherwise compute
                // both Moloid mints off the same entity_seq snapshot and collide.
                burrow: landfallTrigger((state, _self, controller, _landId, index) =>
                    mintCreatureTokens(state, 'moloid_token', controller, 1, { uniq: index })),
            },
        } satisfies MtgCardDef;
