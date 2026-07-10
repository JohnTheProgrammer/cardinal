import { findEntity, modifyEntityCounter } from '../../../../engine/index.js';
import { GameAction } from '../../../../engine/types.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { calculatePower, expireSourceNotOnBattlefield } from '../../utils.js';

/**
         * Gau, Feral Youth — {1}{R} 2/2 Legendary. "Rage — whenever Gau
         * attacks, put a +1/+1 counter on it. At the beginning of each end
         * step, if a card left your graveyard this turn, Gau deals damage equal
         * to its power to each opponent." Reads the NEW
         * cards_left_graveyard_this_turn counter (bumped at the graveyard-leave
         * chokepoint) at end step.
         */
export const gau_feral_youth = {
            id: 'gau_feral_youth', name: 'Gau, Feral Youth', types: ['creature'], manaCost: '1R',
            text: 'Rage — Whenever Gau attacks, put a +1/+1 counter on it.\nAt the beginning of each end step, if a card left your graveyard this turn, Gau deals damage equal to its power to each opponent.',
            supertypes: ['Legendary'], colors: ['R'], subtypes: ['Human', 'Berserker'], power: 2, toughness: 2,
            triggers: {
                rage: {
                    on: 'DECLARE_ATTACKERS',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action) => {
                        if (!((action.payload?.attackerIds as string[] | undefined) ?? []).includes(self.id)) return [];
                        return [modifyEntityCounter({ entityId: self.id, counterKey: 'plus1', operation: 'add', value: 1 })];
                    },
                },
                rampage: {
                    on: 'END_STEP_BEGAN',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self) => {
                        const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id);
                        if (!loc || loc.fieldName !== 'battlefield') return [];
                        if (((state.counters.cards_left_graveyard_this_turn[loc.playerId!] as number | undefined) ?? 0) <= 0) return []; // "if a card left your graveyard this turn"
                        const power = calculatePower(state, loc.entity as MtgCardInstance);
                        if (power <= 0) return [];
                        return state.players.filter(p => p !== loc.playerId)
                            .map(p => ({ type: 'DAMAGE_TARGET', payload: { targetId: p, amount: power, sourceId: self.id } } as GameAction));
                    },
                },
            },
        } satisfies MtgCardDef;
