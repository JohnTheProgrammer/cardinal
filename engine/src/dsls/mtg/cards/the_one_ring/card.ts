import { addEffect, findEntity, modifyEntityCounter } from '../../../../engine/index.js';
import { mintFromSeq } from '../../../shared.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { expireSourceNotOnBattlefield } from '../../utils.js';
import { modifyCounter } from '../../writes.js';

export const the_one_ring = {
            id: 'the_one_ring', name: 'The One Ring', types: ['artifact'], manaCost: '4',
            text: 'Indestructible. When The One Ring enters, if you cast it, you gain protection from everything until your next turn. At the beginning of your upkeep, you lose 1 life for each burden counter on The One Ring. {T}: Put a burden counter on The One Ring, then draw a card for each burden counter on The One Ring.',
            supertypes: ['Legendary'], indestructible: true,
            triggers: {
                shelter: {
                    on: 'PERMANENT_ENTERED',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, _index) => {
                        if ((action.payload?.entityId as string | undefined) !== self.id) return [];
                        // "If you cast it": a cast card carries the cast-time
                        // controller stamp; a reanimated/Tinkered Ring does not.
                        if (self.counters?.controller === undefined) return [];
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)!.playerId!;
                        const { base: seq, bump } = mintFromSeq(state);
                        return [bump, addEffect({ effect: {
                            instanceId: `one_ring_shelter_${controller}_${seq}`,
                            sourceInstanceId: self.id, sourceTemplateId: 'the_one_ring',
                            kind: 'permission', key: 'protection_everything', order: 0,
                            targetId: controller,
                            counters: { expiresAfterTurn: state.turnState.turnNumber + 1 },
                        } })];
                    },
                },
                burden: {
                    on: 'UPKEEP_BEGAN',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, _index) => {
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller || action.payload?.playerId !== controller) return [];
                        const n = (self.counters?.burden as number | undefined) ?? 0;
                        return n > 0 ? [modifyCounter({ counterId: 'health', playerId: controller, operation: 'add', value: -n })] : [];
                    },
                },
            },
            abilities: {
                delve_deep: {
                    name: 'The One Ring: burden counter, then draw per burden',
                    tapCost: true,
                    resolveEffect: (state, instance, controllerId, _t) => {
                        const source = instance.counters!.source as string;
                        const ring = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, source)?.entity as MtgCardInstance | undefined;
                        if (!ring) return [];
                        const n = ((ring.counters?.burden as number | undefined) ?? 0) + 1;
                        return [
                            modifyEntityCounter({ entityId: source, counterKey: 'burden', operation: 'add', value: 1 }),
                            { type: 'DRAW_CARD', payload: { playerId: controllerId, ...(n > 1 ? { count: n } : {}) } },
                        ];
                    },
                },
            },
        } satisfies MtgCardDef;
