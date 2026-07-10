import { findEntity, modifyEntityCounter } from '../../../../engine/index.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { expireSourceNotOnBattlefield, targetCreature } from '../../utils.js';
import { moveEntity } from '../../writes.js';
import { jailerReleaseTrigger } from '../shared/builders.js';

export const parallax_wave = {
            id: 'parallax_wave', name: 'Parallax Wave', types: ['enchantment'], manaCost: '2WW',
            text: 'Fading 5. Remove a fade counter from this enchantment: Exile target creature. When this enchantment leaves the battlefield, each player returns to the battlefield all cards they own exiled with it.',
            triggers: {
                fade_in: {
                    on: 'PERMANENT_ENTERED',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, _index) => {
                        if ((action.payload?.entityId as string | undefined) !== self.id) return [];
                        return [modifyEntityCounter({ entityId: self.id, counterKey: 'fade', operation: 'set', value: 5 })];
                    },
                },
                fade_out: {
                    on: 'UPKEEP_BEGAN',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, _index) => {
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller || action.payload?.playerId !== controller) return [];
                        const n = (self.counters?.fade as number | undefined) ?? 0;
                        if (n > 0) return [modifyEntityCounter({ entityId: self.id, counterKey: 'fade', operation: 'add', value: -1 })];
                        return [moveEntity({ entityId: self.id, toField: 'graveyard', toPlayerId: ((self as MtgCardInstance).owner as string | undefined) ?? controller })];
                    },
                },
                release: jailerReleaseTrigger('parallax_wave'),
            },
            abilities: {
                wave: {
                    name: 'Parallax Wave: remove a fade counter — exile target creature',
                    costComponents: { removeSourceCounter: { counterKey: 'fade', count: 1 } },
                    validateTargets: targetCreature('a creature on the battlefield'),
                    resolveEffect: (state, instance, _c, targets) => {
                        const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, targets[0]!);
                        if (!loc || loc.fieldName !== 'battlefield') return [];
                        const perm = loc.entity as MtgCardInstance;
                        return [
                            moveEntity({ entityId: targets[0]!, toField: 'exile', toPlayerId: (perm.owner as string | undefined) ?? loc.playerId! }),
                            modifyEntityCounter({ entityId: targets[0]!, counterKey: 'jailedBy', operation: 'set', value: instance.counters!.source as string }),
                        ];
                    },
                },
            },
        } satisfies MtgCardDef;
