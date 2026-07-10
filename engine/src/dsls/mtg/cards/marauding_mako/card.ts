import { findEntity, modifyEntityCounter } from '../../../../engine/index.js';
import { GameAction } from '../../../../engine/types.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { expireSourceNotOnBattlefield } from '../../utils.js';

/** Marauding Mako — discard-fed growth + cycling. "one or more cards …
         *  that many counters": DISCARD_CARD fires per card, so a batch nets the
         *  right total via +1 per firing. */
export const marauding_mako = {
            id: 'marauding_mako', name: 'Marauding Mako', types: ['creature'], manaCost: 'R',
            text: 'Whenever you discard one or more cards, put that many +1/+1 counters on this creature.\nCycling {2}',
            subtypes: ['Shark', 'Pirate'], power: 1, toughness: 1,
            cycling: { cost: '2' },
            triggers: {
                // "Whenever you discard ONE OR MORE cards, put THAT MANY +1/+1
                // counters" — coalesce the batch and add the count of the
                // controller's own discards (a symmetric discard would otherwise
                // over-count opponents' cards).
                feed: {
                    on: 'DISCARD_CARD',
                    coalesceBatch: true,
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, _index) => {
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller) return [];
                        const batch = (action.payload?.coalescedActions as GameAction[] | undefined) ?? [action];
                        const mine = batch.filter(a => a.payload?.playerId === controller).length;
                        if (mine === 0) return [];
                        return [modifyEntityCounter({ entityId: self.id, counterKey: 'plus1', operation: 'add', value: mine })];
                    },
                },
            },
        } satisfies MtgCardDef;
