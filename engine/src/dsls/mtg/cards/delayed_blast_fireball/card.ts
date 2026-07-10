import { GameAction } from '../../../../engine/types.js';
import { MtgCardDef } from '../../types.js';
import { isCreatureNow } from '../../utils.js';

/** Delayed Blast Fireball — Pyroclasm-to-opponents; 5 instead of 2 if it
         *  was cast from exile (reads the cast-time `fromZone` stamp). Foretell
         *  {4}{R}{R} — the classic "cast from exile for the bonus" payoff. */
export const delayed_blast_fireball = {
            id: 'delayed_blast_fireball', name: 'Delayed Blast Fireball', types: ['instant'], manaCost: '1RR',
            text: 'Delayed Blast Fireball deals 2 damage to each opponent and each creature they control. If this spell was cast from exile, it deals 5 damage to each opponent and each creature they control instead.\nForetell {4}{R}{R}',
            foretell: { exileCost: '2', castCost: '4RR' },
            resolveEffect: (state, instance, controllerId) => {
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
            },
        } satisfies MtgCardDef;
