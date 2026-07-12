/** Bespoke hooks for yavimaya_cradle_of_growth — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { MtgCardDef } from '../../types.js';
import { currentTypes } from '../../utils.js';

export const modifiers: NonNullable<MtgCardDef['modifiers']> = {
                forestify: {
                    aura: true,
                    matchTarget: (state, _source, target) => currentTypes(state, target).includes('land'),
                    modifySubtypes: (subtypes) => subtypes.includes('Forest') ? subtypes : [...subtypes, 'Forest'],
                },
            };
