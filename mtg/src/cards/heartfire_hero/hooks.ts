/** Bespoke hooks for heartfire_hero — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity, modifyEntityCounter } from '@cardinal/engine/engine/index.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { becameTargeted, calculatePower, expireSourceNotOnBattlefield } from '../../utils.js';

export const triggers: NonNullable<MtgCardDef['triggers']> = {
                valiant: {
                    on: ['SPELL_CAST', 'ACTIVATE_ABILITY'],
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action) => {
                        // Valiant: targeted by a spell/ability YOU control, first time each turn.
                        if (becameTargeted(state, self, action, { by: 'you' }).length === 0) return [];
                        if (((self.counters?.['activations_valiant'] as number | undefined) ?? 0) >= 1) return [];
                        return [
                            modifyEntityCounter({ entityId: self.id, counterKey: 'activations_valiant', operation: 'add', value: 1 }),
                            modifyEntityCounter({ entityId: self.id, counterKey: 'plus1', operation: 'add', value: 1 }),
                        ];
                    },
                },
            };

export const handleDeath: NonNullable<MtgCardDef['handleDeath']> = (state, instance) => {
                const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, instance.id)?.playerId;
                const power = calculatePower(state, instance); // last-known info
                if (power <= 0) return [];
                return state.players.filter(p => p !== controller).map(p => (
                    { type: 'DAMAGE_TARGET', payload: { targetId: p, amount: power, sourceId: instance.id } }
                ));
            };
