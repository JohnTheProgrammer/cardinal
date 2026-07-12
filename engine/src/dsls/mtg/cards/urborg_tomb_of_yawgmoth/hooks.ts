/** Bespoke hooks for urborg_tomb_of_yawgmoth — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { MtgCardDef } from '../../types.js';
import { currentTypes } from '../../utils.js';

 // its own {T}:{B} comes from being a Swamp (CR 305.6 intrinsics)
export const modifiers: NonNullable<MtgCardDef['modifiers']> = {
                swampify: {
                    aura: true,
                    // EFFECTIVE types — the fold is reentrancy-guarded (a reentrant
                    // read returns printed), so "each land" honors an animated land.
                    matchTarget: (state, _source, target) => currentTypes(state, target).includes('land'),
                    modifySubtypes: (subtypes) => subtypes.includes('Swamp') ? subtypes : [...subtypes, 'Swamp'],
                },
            };
