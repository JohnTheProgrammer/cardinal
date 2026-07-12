/** Bespoke hooks for miracle_cast — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { concealEntity, modifyEntityCounter } from '@cardinal/engine/engine/index.js';
import { MtgCardDef } from '../../types.js';

export const resolveChoice: NonNullable<MtgCardDef['resolveChoice']> = (state, instance, answer) => {
                const sourceId = instance.counters?.source as string;
                const pid = instance.counters?.chooser as string;
                if (!(answer as any).cast) {
                    // Declined: the card stays in (private) hand — retract the
                    // miracle_reveal's public reveal, or it stays known to
                    // everyone forever (a standing leak).
                    return [concealEntity({ entityIds: [sourceId] })];
                }
                return [
                    modifyEntityCounter({ entityId: sourceId, counterKey: 'castWindow', operation: 'set', value: state.turnState.turnNumber }),
                    { type: 'CAST_SPELL', playerId: pid, payload: { cardId: sourceId, method: 'miracle', window: true } }
                ];
            };
