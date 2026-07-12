/** Bespoke hooks for zuran_orb — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { MtgCardDef } from '../../types.js';
import { gainLife } from '../../utils.js';

export const abilities: NonNullable<MtgCardDef['abilities']> = {
                gain: {
                    name: 'Zuran Orb: sacrifice a land, gain 2 life',
                    text: 'Sacrifice a land: You gain 2 life.',
                    costComponents: { sacrifice: { type: 'land', count: 1 } },
                    // First life-gain in the pool — THROUGH gainLife, which
                    // consults the cant_gain_life flag (Screaming Nemesis).
                    resolveEffect: (state, _instance, controllerId) => gainLife(state, controllerId, 2),
                },
            };
