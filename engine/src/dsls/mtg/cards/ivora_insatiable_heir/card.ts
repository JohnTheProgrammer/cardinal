import { findEntity, modifyEntityCounter } from '../../../../engine/index.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { expireSourceNotOnBattlefield, mintCreatureTokens } from '../../utils.js';

/** Ivora — Blood on ETB/combat + a discard-fed +1/+1 (DISCARD_CARD). */
export const ivora_insatiable_heir = {
            id: 'ivora_insatiable_heir', name: 'Ivora, Insatiable Heir', types: ['creature'], manaCost: '1R',
            text: 'Trample\nWhen Ivora enters and whenever it deals combat damage to a player, create a Blood token.\nWhenever you discard a card, put a +1/+1 counter on Ivora.',
            supertypes: ['Legendary'], subtypes: ['Vampire', 'Warrior'], power: 1, toughness: 1, trample: true,
            triggers: {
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
            },
        } satisfies MtgCardDef;
