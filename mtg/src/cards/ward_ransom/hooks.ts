/** Bespoke hooks for ward_ransom — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { removeEntity } from '@cardinal/engine/engine/index.js';
import { MtgCardDef } from '../../types.js';
import { planAndPay } from '../../utils.js';
import { modifyCounter } from '../../writes.js';

export const validateAnswer: NonNullable<MtgCardDef['validateAnswer']> = (state, choice, answer, chooserId) => {
                if (typeof (answer as { pay?: unknown })?.pay !== 'boolean') return 'Answer must be { pay: boolean }.';
                if ((answer as { pay: boolean }).pay) {
                    if (choice.counters?.life === true) {
                        // Ward — Pay N life: payable only from a positive total.
                        return (state.counters.health[chooserId] ?? 0) >= (choice.counters.amount as number)
                            ? true : `Cannot pay ${choice.counters.amount} life.`;
                    }
                    const cost = String(choice.counters!.amount);
                    if (planAndPay(state, chooserId, cost) === null) {
                        return `Cannot pay ward {${cost}} (floating + untapped sources).`;
                    }
                }
                return true;
            };

export const resolveChoice: NonNullable<MtgCardDef['resolveChoice']> = (state, choice, answer, chooserId) => {
                if ((answer as { pay: boolean }).pay) {
                    if (choice.counters?.life === true) {
                        return [modifyCounter({ counterId: 'health', playerId: chooserId, operation: 'add', value: -(choice.counters.amount as number) })];
                    }
                    return planAndPay(state, chooserId, String(choice.counters!.amount))!;
                }
                const stackObject = choice.counters!.stackObject as string;
                if (choice.counters!.kind === 'spell') {
                    return [{ type: 'SPELL_COUNTERED', payload: { targetId: stackObject } }];
                }
                // A countered ABILITY simply leaves the stack.
                return state.fields.stack.some(c => c.id === stackObject)
                    ? [removeEntity({ entityId: stackObject })] : [];
            };
