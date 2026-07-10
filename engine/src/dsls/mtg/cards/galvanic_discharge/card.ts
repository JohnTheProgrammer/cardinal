import { MtgCardDef, choiceTemplateId } from '../../types.js';
import { postChoice, targetCreatureOrPlaneswalker } from '../../utils.js';
import { modifyCounter } from '../../writes.js';

/** Galvanic Discharge — the pool's first ENERGY client: gain {E}{E}{E},
         *  then a mid-resolution choice spends any amount as damage. */
export const galvanic_discharge = {
            id: 'galvanic_discharge', name: 'Galvanic Discharge', types: ['instant'], manaCost: 'R',
            text: 'Choose target creature or planeswalker. You get {E}{E}{E}, then you may pay any amount of {E}. Galvanic Discharge deals that much damage to that permanent.',
            validateTargets: targetCreatureOrPlaneswalker,
            resolveEffect: (state, _i, controllerId, targets) => [
                modifyCounter({ counterId: 'energy', playerId: controllerId, operation: 'add', value: 3 }),
                ...postChoice(state, choiceTemplateId('galvanic_discharge', 'spend'), controllerId, {
                    target: targets[0]!,
                }, targets[0]!),
            ],
            choices: {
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
            },
        } satisfies MtgCardDef;
