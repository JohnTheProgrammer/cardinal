/** Bespoke hooks for ocelot_pride — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity } from '@cardinal/engine/engine/index.js';
import { GameAction } from '@cardinal/engine/engine/types.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { expireSourceNotOnBattlefield, mintCreatureTokens } from '../../utils.js';

export const triggers: NonNullable<MtgCardDef['triggers']> = {
                pride: {
                    on: 'END_STEP_BEGAN',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller || action.payload?.playerId !== controller) return [];
                        if ((state.counters.life_gained_this_turn[controller] ?? 0) <= 0) return [];
                        // Group mints per template — sibling same-template mint
                        // calls read the same seq (the simultaneity law).
                        const litters = new Map<string, number>([['cat_white_token', 1]]);
                        if (state.counters.city_blessing[controller]) {
                            litters.set('cat_white_token', 2); // the new Cat + its copy
                            for (const perm of state.fields.battlefield[controller] || []) {
                                if (perm.isToken === true && perm.counters?.enteredOnTurn === state.turnState.turnNumber) {
                                    litters.set(perm.entityId, (litters.get(perm.entityId) ?? 0) + 1);
                                }
                            }
                        }
                        const actions: GameAction[] = [];
                        for (const [tpl, n] of litters) {
                            actions.push(...mintCreatureTokens(state, tpl, controller, n, { uniq: index }));
                        }
                        return actions;
                    },
                },
            };
