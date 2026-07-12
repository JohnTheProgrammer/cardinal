/** Bespoke hooks for overlord_of_the_mistmoors — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity, modifyEntityCounter } from '@cardinal/engine/engine/index.js';
import { GameState } from '@cardinal/engine/engine/types.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { chosenMethod, expireSourceNotOnBattlefield, mintCreatureTokens } from '../../utils.js';

export const triggers: NonNullable<MtgCardDef['triggers']> = {
                swarm: {
                    on: ['PERMANENT_ENTERED', 'DECLARE_ATTACKERS'],
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller) return [];
                        if (action.type === 'PERMANENT_ENTERED' && (action.payload?.entityId as string | undefined) !== self.id) return [];
                        if (action.type === 'DECLARE_ATTACKERS' && !((action.payload?.attackerIds as string[] | undefined) ?? []).includes(self.id)) return [];
                        return mintCreatureTokens(state, 'insect_flying_token', controller, 2, { uniq: index });
                    },
                },
                impend: {
                    on: 'PERMANENT_ENTERED',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, _index) => {
                        if ((action.payload?.entityId as string | undefined) !== self.id) return [];
                        if (chosenMethod(self as MtgCardInstance) !== 'impending') return [];
                        return [modifyEntityCounter({ entityId: self.id, counterKey: 'time', operation: 'set', value: 4 })];
                    },
                },
                tick: {
                    on: 'END_STEP_BEGAN',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, _index) => {
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller || action.payload?.playerId !== controller) return [];
                        const t = (self.counters?.time as number | undefined) ?? 0;
                        return t > 0 ? [modifyEntityCounter({ entityId: self.id, counterKey: 'time', operation: 'add', value: -1 })] : [];
                    },
                },
            };

export const modifiers: NonNullable<MtgCardDef['modifiers']> = {
                impending_shell: {
                    modifyTypes: (types: string[], _s: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>, target: MtgCardInstance) =>
                        ((target.counters?.time as number | undefined) ?? 0) > 0 ? types.filter(t => t !== 'creature') : types,
                },
            };
