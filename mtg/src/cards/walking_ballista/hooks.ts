/** Bespoke hooks for walking_ballista — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity, modifyEntityCounter } from '@cardinal/engine/engine/index.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { enterBattlefield, targetCreatureOrPlayer } from '../../utils.js';

            // "Enters with X +1/+1 counters" must apply AT entry, in the same
            // batch — a bare ETB trigger is too late (the 0/0 SBA kills it
            // before the trigger resolves). Set the counters right after the
            // chokepoint move, before onStateSettled runs.
export const resolveSpell: NonNullable<MtgCardDef['resolveSpell']> = (state, instance, controllerId, _targets) => {
                const x = (instance.counters?.x as number | undefined) ?? 0;
                return [
                    ...enterBattlefield(state, instance, controllerId),
                    ...(x > 0 ? [modifyEntityCounter({ entityId: instance.id, counterKey: 'plus1', operation: 'add', value: x })] : []),
                ];
            };

export const abilities: NonNullable<MtgCardDef['abilities']> = {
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
            };
