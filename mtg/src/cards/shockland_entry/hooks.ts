/** Bespoke hooks for shockland_entry — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity, modifyEntityCounter } from '@cardinal/engine/engine/index.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { booleanAnswers } from '../../utils.js';
import { modifyCounter } from '../../writes.js';

export const enumerateAnswers: NonNullable<MtgCardDef['enumerateAnswers']> = booleanAnswers('payLife');

export const validateAnswer: NonNullable<MtgCardDef['validateAnswer']> = (state, choice, answer, chooserId) => {
                const pay = (answer as { payLife?: unknown })?.payLife;
                const cost = (choice.counters?.life as number | undefined) ?? 2;
                if (typeof pay !== 'boolean') return 'Answer must be { payLife: boolean }.';
                if (pay && (state.counters.health[chooserId] ?? 0) < cost) return `Cannot pay ${cost} life.`;
                return true;
            };

export const resolveChoice: NonNullable<MtgCardDef['resolveChoice']> = (state, choice, answer, chooserId) => {
                const land = choice.counters!.land as string;
                const cost = (choice.counters?.life as number | undefined) ?? 2;
                if ((answer as { payLife: boolean }).payLife) {
                    return [modifyCounter({ counterId: 'health', playerId: chooserId, operation: 'add', value: -cost })];
                }
                return findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, land)
                    ? [modifyEntityCounter({ entityId: land, counterKey: 'tapped', operation: 'set', value: true })]
                    : [];
            };
