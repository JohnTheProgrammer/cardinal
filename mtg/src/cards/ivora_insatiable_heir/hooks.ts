/** Bespoke hooks for ivora_insatiable_heir — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity, modifyEntityCounter } from '@cardinal/engine/engine/index.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { expireSourceNotOnBattlefield, mintCreatureTokens } from '../../utils.js';

export const triggers: NonNullable<MtgCardDef['triggers']> = {
                thirst: {
                    on: ['PERMANENT_ENTERED', 'DAMAGE_DEALT'],
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller) return [];
                        if (action.type === 'PERMANENT_ENTERED') {
                            if ((action.payload?.entityId as string | undefined) !== self.id) return [];
                        } else {
                            const p = action.payload as { targetId: string; sourceId?: string; combat?: boolean };
                            if (p.sourceId !== self.id || p.combat !== true || !state.players.includes(p.targetId)) return [];
                        }
                        return mintCreatureTokens(state, 'blood_token', controller, 1, { uniq: index });
                    },
                },
                engorge: {
                    on: 'DISCARD_CARD',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, _index) => {
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller || action.payload?.playerId !== controller) return [];
                        return [modifyEntityCounter({ entityId: self.id, counterKey: 'plus1', operation: 'add', value: 1 })];
                    },
                },
            };
