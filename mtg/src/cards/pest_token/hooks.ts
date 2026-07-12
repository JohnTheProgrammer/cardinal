/** Bespoke hooks for pest_token — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { MtgCardDef } from '../../types.js';
import { gainLife } from '../../utils.js';

export const triggers: NonNullable<MtgCardDef['triggers']> = {
                morsel: {
                    on: 'CREATURE_DIED',
                    looksBack: true,
                    handle: (state, self, action, _index) => {
                        if ((action.payload?.entityId as string | undefined) !== self.id) return [];
                        const controller = action.payload?.controllerId as string | undefined;
                        return controller ? gainLife(state, controller, 1) : [];
                    },
                },
            };
