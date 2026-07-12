/** Bespoke hooks for parallax_wave — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity, modifyEntityCounter } from '@cardinal/engine/engine/index.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { expireSourceNotOnBattlefield, targetCreature } from '../../utils.js';
import { moveEntity } from '../../writes.js';
import { jailerReleaseTrigger } from '../shared/builders.js';

export const triggers: NonNullable<MtgCardDef['triggers']> = {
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
            };

export const abilities: NonNullable<MtgCardDef['abilities']> = {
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
            };
