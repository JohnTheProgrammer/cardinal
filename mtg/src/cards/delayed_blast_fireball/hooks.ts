/** Bespoke hooks for delayed_blast_fireball — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { GameAction } from '@cardinal/engine/engine/types.js';
import { MtgCardDef } from '../../types.js';
import { isCreatureNow } from '../../utils.js';

export const resolveEffect: NonNullable<MtgCardDef['resolveEffect']> = (state, instance, controllerId) => {
                const amount = instance.counters?.fromZone === 'exile' ? 5 : 2;
                const actions: GameAction[] = [];
                for (const p of state.players) {
                    if (p === controllerId) continue;
                    actions.push({ type: 'DAMAGE_TARGET', payload: { targetId: p, amount, sourceId: instance.id } });
                    for (const c of state.fields.battlefield[p] || []) {
                        if (isCreatureNow(state, c)) {
                            actions.push({ type: 'DAMAGE_TARGET', payload: { targetId: c.id, amount, sourceId: instance.id } });
                        }
                    }
                }
                return actions;
            };
