/** Bespoke hooks for mole_man — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { MtgCardDef } from '../../types.js';
import { mintCreatureTokens } from '../../utils.js';
import { landfallTrigger } from '../shared/builders.js';

export const triggers: NonNullable<MtgCardDef['triggers']> = {
                // COLLISION-PROOFING (spec §4.1a): this mints the token DIRECTLY
                // in the reflexive handler (michelangelo's spawn trigger shape),
                // so it MUST carry `uniq: index` — two lands entering in one
                // settle batch (Nissa's -8 puts any number of Forests onto the
                // battlefield in a single resolveChoice) would otherwise compute
                // both Moloid mints off the same entity_seq snapshot and collide.
                burrow: landfallTrigger((state, _self, controller, _landId, index) =>
                    mintCreatureTokens(state, 'moloid_token', controller, 1, { uniq: index })),
            };
