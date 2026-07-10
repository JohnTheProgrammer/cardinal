import { findEntity, modifyEntityCounter } from '../../../../engine/index.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields, abilityTemplateId } from '../../types.js';
import { calculatePower, expireSourceNotOnBattlefield, isCreatureNow, mintAbilityOnStack } from '../../utils.js';

export const ouroboroid = {
            id: 'ouroboroid', name: 'Ouroboroid', types: ['creature'], manaCost: '2GG',
            text: "At the beginning of combat on your turn, put X +1/+1 counters on each creature you control, where X is this creature's power.",
            subtypes: ['Plant', 'Wurm'], power: 1, toughness: 3,
            triggers: {
                // Mint a stack ability so X ("this creature's power") is computed
                // AS THE ABILITY RESOLVES (CR 611.2c), not baked at collection.
                // Two Ouroboroids trigger off one COMBAT_BEGAN and resolve one at a
                // time: the first's counters land, then the second reads its now
                // larger power — both reach power 4, not 3.
                surge: {
                    on: 'COMBAT_BEGAN',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller || action.payload?.playerId !== controller) return [];
                        return mintAbilityOnStack(state, abilityTemplateId('ouroboroid', 'surge_resolve'), self.id, controller, [], index);
                    },
                },
            },
            abilities: {
                surge_resolve: {
                    name: "Ouroboroid: +1/+1 counters on each creature you control equal to its power",
                    activated: false,
                    resolveEffect: (state, instance, controllerId) => {
                        const controller = (instance.counters?.controller as string | undefined) ?? controllerId;
                        const source = instance.counters?.source as string | undefined;
                        if (!controller || !source) return [];
                        const srcLoc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, source);
                        if (!srcLoc || srcLoc.fieldName !== 'battlefield') return [];
                        // X = the source's LIVE power at resolution (CR 611.2c).
                        const x = calculatePower(state, srcLoc.entity as MtgCardInstance);
                        if (x <= 0) return [];
                        return (state.fields.battlefield[controller] || [])
                            .filter(c => isCreatureNow(state, c))
                            .map(c => modifyEntityCounter({ entityId: c.id, counterKey: 'plus1', operation: 'add', value: x }));
                    },
                },
            },
        } satisfies MtgCardDef;
