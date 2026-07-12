/** Bespoke hooks for etali_primal_sickness — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { MtgCardDef } from '../../types.js';
import { expireSourceNotOnBattlefield } from '../../utils.js';
import { modifyCounter } from '../../writes.js';

export const triggers: NonNullable<MtgCardDef['triggers']> = {
                envenom: {
                    on: 'DAMAGE_DEALT',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, _index) => {
                        const p = action.payload as { targetId: string; amount: number; sourceId?: string; combat?: boolean };
                        if (p.sourceId !== self.id || p.combat !== true || !state.players.includes(p.targetId)) return [];
                        return [modifyCounter({ counterId: 'poison', playerId: p.targetId, operation: 'add', value: p.amount })];
                    },
                },
            };
