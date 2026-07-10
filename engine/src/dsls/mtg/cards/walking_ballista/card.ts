import { findEntity, modifyEntityCounter } from '../../../../engine/index.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { enterBattlefield, targetCreatureOrPlayer } from '../../utils.js';

export const walking_ballista = {
            id: 'walking_ballista', name: 'Walking Ballista', types: ['artifact', 'creature'], manaCost: 'XX',
            text: 'This creature enters with X +1/+1 counters on it. {4}: Put a +1/+1 counter on this creature. Remove a +1/+1 counter from this creature: It deals 1 damage to any target.',
            colors: [], subtypes: ['Construct'], power: 0, toughness: 0,
            // "Enters with X +1/+1 counters" must apply AT entry, in the same
            // batch — a bare ETB trigger is too late (the 0/0 SBA kills it
            // before the trigger resolves). Set the counters right after the
            // chokepoint move, before onStateSettled runs.
            resolveSpell: (state, instance, controllerId, _targets) => {
                const x = (instance.counters?.x as number | undefined) ?? 0;
                return [
                    ...enterBattlefield(state, instance, controllerId),
                    ...(x > 0 ? [modifyEntityCounter({ entityId: instance.id, counterKey: 'plus1', operation: 'add', value: x })] : []),
                ];
            },
            abilities: {
                grow: {
                    name: 'Walking Ballista: put a +1/+1 counter on it', manaCost: '4',
                    resolveEffect: (state, instance, _c, _targets) => {
                        const source = instance.counters!.source as string;
                        return findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, source)?.fieldName === 'battlefield'
                            ? [modifyEntityCounter({ entityId: source, counterKey: 'plus1', operation: 'add', value: 1 })] : [];
                    },
                },
                fire: {
                    name: 'Walking Ballista: remove a +1/+1 counter, deal 1 damage to any target',
                    costComponents: { removeSourceCounter: { counterKey: 'plus1', count: 1 } },
                    validateTargets: targetCreatureOrPlayer,
                    resolveEffect: (_state, instance, _c, targets) => [
                        { type: 'DAMAGE_TARGET', payload: { targetId: targets[0]!, amount: 1, sourceId: instance.counters!.source as string } },
                    ],
                },
            },
        } satisfies MtgCardDef;
