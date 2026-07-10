import { findEntity, modifyEntityCounter } from '../../../../engine/index.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { mintCreatureTokens } from '../../utils.js';

export const retrofitter_foundry = {
            id: 'retrofitter_foundry', name: 'Retrofitter Foundry', types: ['artifact'], manaCost: '1',
            text: '{3}: Untap this artifact.\n{2}, {T}: Create a 1/1 colorless Servo artifact creature token.\n{1}, {T}, Sacrifice a Servo: Create a 1/1 colorless Thopter artifact creature token with flying.\n{T}, Sacrifice a Thopter: Create a 4/4 colorless Construct artifact creature token.',
            abilities: {
                unwind: {
                    name: 'Retrofitter Foundry: untap this artifact', manaCost: '3',
                    resolveEffect: (state, instance) => {
                        const source = instance.counters!.source as string;
                        return findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, source)?.fieldName === 'battlefield'
                            ? [modifyEntityCounter({ entityId: source, counterKey: 'tapped', operation: 'set', value: false })] : [];
                    },
                },
                make_servo: {
                    name: 'Retrofitter Foundry: create a Servo', manaCost: '2', tapCost: true,
                    resolveEffect: (state, _instance, controllerId) => mintCreatureTokens(state, 'servo_token', controllerId, 1),
                },
                make_thopter: {
                    name: 'Retrofitter Foundry: sacrifice a Servo, create a Thopter', manaCost: '1', tapCost: true,
                    costComponents: { sacrifice: { subtype: 'Servo', count: 1 } },
                    resolveEffect: (state, _instance, controllerId) => mintCreatureTokens(state, 'thopter_colorless_token', controllerId, 1),
                },
                make_construct: {
                    name: 'Retrofitter Foundry: sacrifice a Thopter, create a Construct', tapCost: true,
                    costComponents: { sacrifice: { subtype: 'Thopter', count: 1 } },
                    resolveEffect: (state, _instance, controllerId) => mintCreatureTokens(state, 'construct_4_4_token', controllerId, 1),
                },
            },
        } satisfies MtgCardDef;
