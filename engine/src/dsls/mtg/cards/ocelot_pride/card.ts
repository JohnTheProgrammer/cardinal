import { findEntity } from '../../../../engine/index.js';
import { GameAction } from '../../../../engine/types.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { expireSourceNotOnBattlefield, mintCreatureTokens } from '../../utils.js';

export const ocelot_pride = {
            id: 'ocelot_pride', name: 'Ocelot Pride', types: ['creature'], manaCost: 'W',
            text: "First strike, lifelink. Ascend. At the beginning of your end step, if you gained life this turn, create a 1/1 white Cat creature token. Then if you have the city's blessing, for each token you control that entered this turn, create a token that's a copy of it.",
            subtypes: ['Cat'], power: 1, toughness: 1, firstStrike: true, lifelink: true, ascend: true,
            triggers: {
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
            },
        } satisfies MtgCardDef;
