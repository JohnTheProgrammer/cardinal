/** Bespoke hooks for retrofitter_foundry — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity, modifyEntityCounter } from '@cardinal/engine/engine/index.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { mintCreatureTokens } from '../../utils.js';

export const abilities: NonNullable<MtgCardDef['abilities']> = {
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
            };
