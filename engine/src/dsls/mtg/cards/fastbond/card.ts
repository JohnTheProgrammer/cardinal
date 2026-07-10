import { findEntity } from '../../../../engine/index.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { expireSourceNotOnBattlefield } from '../../utils.js';

/** Fastbond — the unlimited land-drop grant (a battlefield-scanned def
         *  flag; no per-turn counter surgery) + a self-damage trigger for every
         *  land beyond the first PLAYED this turn. Hooks the PLAY_LAND action
         *  directly (not a PERMANENT_ENTERED landfall approximation): a
         *  fetched/searched land also enters the battlefield but is never
         *  "played", so a landfall-shaped trigger would misfire self-damage on
         *  a fetch once the player had already played 2+ real lands this turn
         *  (lands_played_this_turn only advances on PLAY_LAND, so the fetch's
         *  own entry wouldn't move the counter, but it would still inherit
         *  whatever value real plays had already set — false damage). Gating
         *  on the PLAY_LAND action itself means only real land plays count,
         *  exactly matching the oracle's "whenever you play a land". */
export const fastbond = {
            id: 'fastbond', name: 'Fastbond', types: ['enchantment'], manaCost: 'G',
            text: 'You may play any number of lands on each of your turns.\nWhenever you play a land, if it wasn\'t the first land you played this turn, this enchantment deals 1 damage to you.',
            unlimitedLandDrops: true,
            triggers: {
                overreach: {
                    on: 'PLAY_LAND',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action) => {
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller || action.playerId !== controller) return [];
                        // By the time this trigger fires, the PLAY_LAND batch's own
                        // lands_played_this_turn increment has already applied — so
                        // a value >= 2 means THIS land wasn't the first played.
                        if ((state.counters.lands_played_this_turn[controller] ?? 0) < 2) return [];
                        return [{ type: 'DAMAGE_TARGET', payload: { targetId: controller, amount: 1, sourceId: 'fastbond' } }];
                    },
                },
            },
        } satisfies MtgCardDef;
