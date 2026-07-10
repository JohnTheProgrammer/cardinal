import { findEntity, modifyEntityCounter } from '../../../../engine/index.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { becameTargeted, calculatePower, expireSourceNotOnBattlefield } from '../../utils.js';

/**
         * Heartfire Hero — 1/1: "Valiant — Whenever this creature becomes the
         * target of a spell or ability you control for the first time each
         * turn, put a +1/+1 counter on it. When this creature dies, it deals
         * damage equal to its power to each opponent."
         *
         * Valiant observes CAST_SPELL/ACTIVATE_ABILITY payload targets (the
         * targeting EVENT is the cast, which is exactly when real valiant
         * triggers) with a first-time-each-turn latch (`activations_valiant`,
         * cleanup-swept and reset on re-entry — a new object per CR 400.7).
         * The death effect is `handleDeath`, computed from last-known
         * information: it deals the power it DIED with, counters included.
         */
export const heartfire_hero = {
            id: 'heartfire_hero', name: 'Heartfire Hero', types: ['creature'], manaCost: 'R',
            text: 'Valiant — Whenever this creature becomes the target of a spell or ability you control for the first time each turn, put a +1/+1 counter on it. When this creature dies, it deals damage equal to its power to each opponent.',
            subtypes: ['Mouse', 'Soldier'], power: 1, toughness: 1,
            triggers: {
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
            },
            handleDeath: (state, instance) => {
                const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, instance.id)?.playerId;
                const power = calculatePower(state, instance); // last-known info
                if (power <= 0) return [];
                return state.players.filter(p => p !== controller).map(p => (
                    { type: 'DAMAGE_TARGET', payload: { targetId: p, amount: power, sourceId: instance.id } }
                ));
            },
        } satisfies MtgCardDef;
