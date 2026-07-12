/** Bespoke hooks for wan_shi_tong_librarian — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity, modifyEntityCounter } from '@cardinal/engine/engine/index.js';
import { GameAction } from '@cardinal/engine/engine/types.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { enterBattlefield, expireSourceNotOnBattlefield } from '../../utils.js';

export const validateCast: NonNullable<MtgCardDef['validateCast']> = () => true;

 // Flash
            // X counters must land AT entry (the Walking Ballista shape — a bare
            // ETB trigger is a beat too late); the draw rides along.
export const resolveSpell: NonNullable<MtgCardDef['resolveSpell']> = (state, instance, controllerId, _targets) => {
                const x = (instance.counters?.x as number | undefined) ?? 0;
                const draw = Math.floor(x / 2);
                return [
                    ...enterBattlefield(state, instance, controllerId),
                    ...(x > 0 ? [modifyEntityCounter({ entityId: instance.id, counterKey: 'plus1', operation: 'add', value: x })] : []),
                    ...(draw > 0 ? [{ type: 'DRAW_CARD', payload: { playerId: controllerId, count: draw } } as GameAction] : []),
                ];
            };

export const triggers: NonNullable<MtgCardDef['triggers']> = {
                research: {
                    on: 'LIBRARY_SEARCHED',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, _index) => {
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller) return [];
                        const searcher = action.payload?.playerId as string | undefined;
                        if (!searcher || searcher === controller) return []; // an OPPONENT searches THEIR library
                        return [
                            modifyEntityCounter({ entityId: self.id, counterKey: 'plus1', operation: 'add', value: 1 }),
                            { type: 'DRAW_CARD', payload: { playerId: controller } },
                        ];
                    },
                },
            };
