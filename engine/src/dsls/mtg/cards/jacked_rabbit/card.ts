import { findEntity, modifyEntityCounter } from '../../../../engine/index.js';
import { GameAction } from '../../../../engine/types.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { calculatePower, expireSourceNotOnBattlefield, mintCreatureTokens } from '../../utils.js';

export const jacked_rabbit = {
            id: 'jacked_rabbit', name: 'Jacked Rabbit', types: ['creature'], manaCost: 'X1W',
            text: 'Ravenous. Whenever this creature attacks, create a number of 1/1 white Rabbit creature tokens equal to this creature\'s power.',
            subtypes: ['Rabbit', 'Warrior'], power: 1, toughness: 2,
            triggers: {
                ravenous: {
                    on: 'PERMANENT_ENTERED',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, _index) => {
                        if ((action.payload?.entityId as string | undefined) !== self.id) return [];
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)!.playerId!;
                        const x = (self.counters?.x as number | undefined) ?? 0;
                        return [
                            ...(x > 0 ? [modifyEntityCounter({ entityId: self.id, counterKey: 'plus1', operation: 'add', value: x })] : []),
                            ...(x >= 5 ? [{ type: 'DRAW_CARD', payload: { playerId: controller } } as GameAction] : []),
                        ];
                    },
                },
                multiply: {
                    on: 'DECLARE_ATTACKERS',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        if (!((action.payload?.attackerIds as string[] | undefined) ?? []).includes(self.id)) return [];
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)!.playerId!;
                        const n = calculatePower(state, self as MtgCardInstance);
                        return n > 0 ? mintCreatureTokens(state, 'rabbit_token', controller, n, { uniq: index }) : [];
                    },
                },
            },
        } satisfies MtgCardDef;
