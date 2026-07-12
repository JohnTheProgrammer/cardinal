import { findEntity, modifyEntityCounter } from '@cardinal/engine/engine/index.js';
import { GameAction } from '@cardinal/engine/engine/types.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { expireSourceNotOnBattlefield, gainLife, registerModifier, targetCreature } from '../../utils.js';
import { equipmentDef } from '../shared/builders.js';

export const umezawas_jitte = equipmentDef({
            id: 'umezawas_jitte', name: "Umezawa's Jitte", manaCost: '2', equipCost: '2',
            text: "Whenever equipped creature deals combat damage, put two charge counters on Umezawa's Jitte. Remove a charge counter: Choose one — equipped creature gets +2/+2 until end of turn; or target creature gets -1/-1 until end of turn; or you gain 2 life. Equip {2}",
            extra: { supertypes: ['Legendary'] },
            triggers: {
                charge_up: {
                    // "Whenever equipped creature deals combat damage" is ONE
                    // event per combat-damage step (CR 510.4 / 603.2a), even when
                    // the creature is multi-blocked and its damage splits across
                    // several recipients — so coalesce the settle's DAMAGE_DEALT
                    // batch and add two counters ONCE, not per recipient.
                    on: 'DAMAGE_DEALT',
                    coalesceBatch: true,
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action) => {
                        const host = self.counters?.attachedTo;
                        const batch = (action.payload?.coalescedActions as GameAction[] | undefined) ?? [action];
                        const dealt = batch.some(a => {
                            const p = a.payload as { sourceId?: string; combat?: boolean };
                            return p?.combat === true && p.sourceId === host;
                        });
                        return dealt ? [modifyEntityCounter({ entityId: self.id, counterKey: 'charge', operation: 'add', value: 2 })] : [];
                    },
                },
            },
            abilities: {
                pump: {
                    name: "Jitte: equipped creature +2/+2 (remove a charge counter)",
                    costComponents: { removeSourceCounter: { counterKey: 'charge', count: 1 } },
                    resolveEffect: (state, instance, _c, _targets) => {
                        const source = instance.counters!.source as string;
                        const jitte = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, source);
                        const host = (jitte?.entity as MtgCardInstance | undefined)?.counters?.attachedTo as string | undefined;
                        if (!host || !findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, host)) return [];
                        return registerModifier(state, { key: 'jitte_pump', sourceTemplateId: 'umezawas_jitte', sourceInstanceId: source, targetId: host });
                    },
                },
                shrink: {
                    name: 'Jitte: target creature -1/-1 (remove a charge counter)',
                    costComponents: { removeSourceCounter: { counterKey: 'charge', count: 1 } },
                    validateTargets: targetCreature('a creature on the battlefield'),
                    resolveEffect: (state, instance, _c, targets) =>
                        registerModifier(state, { key: 'jitte_shrink', sourceTemplateId: 'umezawas_jitte', sourceInstanceId: instance.counters!.source as string, targetId: targets[0]! }),
                },
                feast: {
                    name: 'Jitte: gain 2 life (remove a charge counter)',
                    costComponents: { removeSourceCounter: { counterKey: 'charge', count: 1 } },
                    resolveEffect: (state, instance, _c, _targets) =>
                        gainLife(state, instance.counters!.controller as string, 2),
                },
            },
            modifiers: {
                jitte_pump: { calculatePower: (b) => b + 2, calculateToughness: (b) => b + 2, untilEndOfTurn: true },
                jitte_shrink: { calculatePower: (b) => b - 1, calculateToughness: (b) => b - 1, untilEndOfTurn: true },
            },
        });
