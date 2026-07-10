import { findEntity, modifyEntityCounter } from '../../../../engine/index.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { booleanAnswers } from '../../utils.js';
import { modifyCounter } from '../../writes.js';

/** Shared as-enters choice for the ten shocklands. */
export const shockland_entry = {
            id: 'shockland_entry', name: 'Pay life? (Otherwise it enters tapped)', types: ['choice'],
            enumerateAnswers: booleanAnswers('payLife'),
            validateAnswer: (state, choice, answer, chooserId) => {
                const pay = (answer as { payLife?: unknown })?.payLife;
                const cost = (choice.counters?.life as number | undefined) ?? 2;
                if (typeof pay !== 'boolean') return 'Answer must be { payLife: boolean }.';
                if (pay && (state.counters.health[chooserId] ?? 0) < cost) return `Cannot pay ${cost} life.`;
                return true;
            },
            resolveChoice: (state, choice, answer, chooserId) => {
                const land = choice.counters!.land as string;
                const cost = (choice.counters?.life as number | undefined) ?? 2;
                if ((answer as { payLife: boolean }).payLife) {
                    return [modifyCounter({ counterId: 'health', playerId: chooserId, operation: 'add', value: -cost })];
                }
                return findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, land)
                    ? [modifyEntityCounter({ entityId: land, counterKey: 'tapped', operation: 'set', value: true })]
                    : [];
            },
        } satisfies MtgCardDef;
