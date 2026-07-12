/** Bespoke hooks for ouroboroid — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity, modifyEntityCounter } from '@cardinal/engine/engine/index.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields, abilityTemplateId } from '../../types.js';
import { calculatePower, expireSourceNotOnBattlefield, isCreatureNow, mintAbilityOnStack } from '../../utils.js';

export const triggers: NonNullable<MtgCardDef['triggers']> = {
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
            };

export const abilities: NonNullable<MtgCardDef['abilities']> = {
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
            };
