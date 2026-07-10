import { findEntity } from '../../../../engine/index.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { expireSourceNotOnBattlefield } from '../../utils.js';

/** Baleful Strix — the first ARTIFACT CREATURE (multi-type merge's
         *  first dual-typed client) and the first PERMANENT_ENTERED trigger. */
export const baleful_strix = {
            id: 'baleful_strix', name: 'Baleful Strix', types: ['artifact', 'creature'], manaCost: 'UB',
            text: 'Flying, deathtouch. When this creature enters, draw a card.',
            subtypes: ['Bird'], power: 1, toughness: 1, flying: true, deathtouch: true,
            triggers: {
                etb_draw: {
                    on: 'PERMANENT_ENTERED',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action) => {
                        if ((action.payload?.entityId as string | undefined) !== self.id) return [];
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        return controller ? [{ type: 'DRAW_CARD', payload: { playerId: controller } }] : [];
                    },
                },
            },
        } satisfies MtgCardDef;
