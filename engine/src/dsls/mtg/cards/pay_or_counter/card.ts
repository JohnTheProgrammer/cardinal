import { MtgCardDef, MtgFields } from '../../types.js';
import { planAndPay } from '../../utils.js';

/**
         * THE PAY-OR-COUNTER choice ("counter target spell unless its
         * controller pays N"): posted by `postPayOrCounter`, shared by the
         * whole counterspell suite (Mana Tithe, Spell Pierce, Mana Leak,
         * Miscalculation, Spell Stutter, Lose Focus, No More Lies…). A
         * standalone `types:['choice']` template — it belongs to no single
         * card, same as `mulligan`/`cleanup_discard`/`ward_ransom`. Params:
         * `spell` (the stack id), `amount` (the ransom), and an optional
         * `toZone` — Force-of-Negation-style "if countered this way, exile it
         * instead," the same generic destination SPELL_COUNTERED already
         * honors, passed straight through (default: the owner's graveyard).
         */
export const pay_or_counter = {
            id: 'pay_or_counter', name: 'Pay the ransom, or your spell is countered', types: ['choice'],
            validateAnswer: (state, choice, answer, chooserId) => {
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
            },
            resolveChoice: (state, choice, answer, chooserId) => {
                if ((answer as { pay: boolean }).pay) {
                    // Ransom paid (taps + pool spend): the spell stays on the
                    // stack and resolves normally.
                    return planAndPay(state, chooserId, String(choice.counters?.amount ?? 0))!;
                }
                // Unpaid → counter. `toZone` (if set) passes STRAIGHT THROUGH to
                // SPELL_COUNTERED, which defaults to the owner's graveyard.
                const toZone = choice.counters?.toZone as (keyof MtgFields & string) | undefined;
                return [{ type: 'SPELL_COUNTERED', payload: { targetId: choice.counters!.spell as string, ...(toZone ? { toZone } : {}) } }];
            },
        } satisfies MtgCardDef;
