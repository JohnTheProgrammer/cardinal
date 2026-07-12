/** Bespoke hooks for jacked_rabbit — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity, modifyEntityCounter } from '@cardinal/engine/engine/index.js';
import { GameAction } from '@cardinal/engine/engine/types.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { calculatePower, expireSourceNotOnBattlefield, mintCreatureTokens } from '../../utils.js';

export const triggers: NonNullable<MtgCardDef['triggers']> = {
                ravenous: {
                    on: 'PERMANENT_ENTERED',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, _index) => {
                        if ((action.payload?.entityId as string | undefined) !== self.id) return [];
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)!.playerId!;
                        const x = (self.counters?.x as number | undefined) ?? 0;
                        return [
                            ...(x > 0 ? [modifyEntityCounter({ entityId: self.id, counterKey: 'plus1', operation: 'add', value: x })] : []),
                            ...(x >= 5 ? [{ type: 'DRAW_CARD', payload: { playerId: controller } } as GameAction] : []),
                        ];
                    },
                },
                multiply: {
                    on: 'DECLARE_ATTACKERS',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        if (!((action.payload?.attackerIds as string[] | undefined) ?? []).includes(self.id)) return [];
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)!.playerId!;
                        const n = calculatePower(state, self as MtgCardInstance);
                        return n > 0 ? mintCreatureTokens(state, 'rabbit_token', controller, n, { uniq: index }) : [];
                    },
                },
            };
