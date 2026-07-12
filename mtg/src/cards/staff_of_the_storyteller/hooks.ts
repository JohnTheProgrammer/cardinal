/** Bespoke hooks for staff_of_the_storyteller — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity, modifyEntityCounter } from '@cardinal/engine/engine/index.js';
import { GameAction } from '@cardinal/engine/engine/types.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { expireSourceNotOnBattlefield, isCreatureNow, mintCreatureTokens } from '../../utils.js';

export const triggers: NonNullable<MtgCardDef['triggers']> = {
                first_tale: {
                    on: 'PERMANENT_ENTERED',
                    label: 'create a 1/1 Spirit token',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        if ((action.payload?.entityId as string | undefined) !== self.id) return [];
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)!.playerId!;
                        return mintCreatureTokens(state, 'spirit_token_11', controller, 1, { uniq: index });
                    },
                },
                // "Whenever you create ONE OR MORE creature tokens, put A story
                // counter" (CR 603.2a): coalesce the batch so a single creation
                // event of N tokens adds exactly ONE counter, not N.
                chronicle: {
                    on: 'PERMANENT_ENTERED',
                    coalesceBatch: true,
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, _index) => {
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller) return [];
                        const batch = (action.payload?.coalescedActions as GameAction[] | undefined) ?? [action];
                        const madeAToken = batch.some(a => {
                            const enteredId = a.payload?.entityId as string | undefined;
                            if (!enteredId || enteredId === self.id) return false;
                            const entered = (state.fields.battlefield[controller] || []).find(c => c.id === enteredId);
                            return !!entered && entered.isToken === true && isCreatureNow(state, entered);
                        });
                        return madeAToken ? [modifyEntityCounter({ entityId: self.id, counterKey: 'story', operation: 'add', value: 1 })] : [];
                    },
                },
            };

export const abilities: NonNullable<MtgCardDef['abilities']> = {
                tell: {
                    name: 'Staff of the Storyteller: draw a card', manaCost: 'W', tapCost: true,
                    costComponents: { removeSourceCounter: { counterKey: 'story', count: 1 } },
                    resolveEffect: (_s, _i, controllerId, _t) => [{ type: 'DRAW_CARD', payload: { playerId: controllerId } }],
                },
            };
