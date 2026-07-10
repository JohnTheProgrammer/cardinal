import { concealEntity, modifyEntityCounter } from '../../../../engine/index.js';
import { MtgCardDef } from '../../types.js';

export const miracle_cast = {
            id: 'miracle_cast', name: 'Cast via Miracle', types: ['choice'], text: 'Cast this card for its miracle cost?',
            resolveChoice: (state, instance, answer) => {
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
            },
        } satisfies MtgCardDef;
