/** Bespoke hooks for gau_feral_youth — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity, modifyEntityCounter } from '@cardinal/engine/engine/index.js';
import { GameAction } from '@cardinal/engine/engine/types.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { calculatePower, expireSourceNotOnBattlefield } from '../../utils.js';

export const triggers: NonNullable<MtgCardDef['triggers']> = {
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
            };
