/** Bespoke hooks for galvanic_discharge — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { MtgCardDef, choiceTemplateId } from '../../types.js';
import { postChoice } from '../../utils.js';
import { modifyCounter } from '../../writes.js';

export const resolveEffect: NonNullable<MtgCardDef['resolveEffect']> = (state, _i, controllerId, targets) => [
                modifyCounter({ counterId: 'energy', playerId: controllerId, operation: 'add', value: 3 }),
                ...postChoice(state, choiceTemplateId('galvanic_discharge', 'spend'), controllerId, {
                    target: targets[0]!,
                }, targets[0]!),
            ];

export const choices: NonNullable<MtgCardDef['choices']> = {
                spend: {
                    name: 'Galvanic Discharge: pay any amount of {E}',
                    validateAnswer: (state, _choice, answer, chooserId) => {
                        const n = (answer as { spend?: unknown })?.spend;
                        if (typeof n !== 'number' || !Number.isInteger(n) || n < 0) return 'Answer must be { spend: <non-negative integer> }.';
                        if (n > (state.counters.energy[chooserId] ?? 0)) {
                            return `You have ${state.counters.energy[chooserId] ?? 0} energy.`;
                        }
                        return true;
                    },
                    resolveChoice: (state, choice, answer, chooserId) => {
                        const n = (answer as { spend: number }).spend;
                        if (n === 0) return [];
                        return [
                            modifyCounter({ counterId: 'energy', playerId: chooserId, operation: 'add', value: -n }),
                            // Vanished target → the request no-ops (the spell's
                            // targeting already resolved legally).
                            { type: 'DAMAGE_TARGET', payload: { targetId: choice.counters!.target as string, amount: n, sourceId: choice.id } },
                        ];
                    },
                },
            };
