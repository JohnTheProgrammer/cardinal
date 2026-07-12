/** Bespoke hooks for pay_or_counter — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { MtgCardDef, MtgFields } from '../../types.js';
import { planAndPay } from '../../utils.js';

export const validateAnswer: NonNullable<MtgCardDef['validateAnswer']> = (state, choice, answer, chooserId) => {
                if (typeof answer !== 'object' || answer === null
                    || typeof (answer as { pay?: unknown }).pay !== 'boolean') {
                    return 'Answer must be { pay: boolean }.';
                }
                if ((answer as { pay: boolean }).pay) {
                    const cost = String(choice.counters?.amount ?? 0);
                    // CR 601.2g applies to mid-resolution payments too: mana
                    // abilities may be activated while paying.
                    if (planAndPay(state, chooserId, cost) === null) {
                        return `Cannot pay {${cost}} (floating + untapped sources).`;
                    }
                }
                return true;
            };

export const resolveChoice: NonNullable<MtgCardDef['resolveChoice']> = (state, choice, answer, chooserId) => {
                if ((answer as { pay: boolean }).pay) {
                    // Ransom paid (taps + pool spend): the spell stays on the
                    // stack and resolves normally.
                    return planAndPay(state, chooserId, String(choice.counters?.amount ?? 0))!;
                }
                // Unpaid → counter. `toZone` (if set) passes STRAIGHT THROUGH to
                // SPELL_COUNTERED, which defaults to the owner's graveyard.
                const toZone = choice.counters?.toZone as (keyof MtgFields & string) | undefined;
                return [{ type: 'SPELL_COUNTERED', payload: { targetId: choice.counters!.spell as string, ...(toZone ? { toZone } : {}) } }];
            };
