import { findEntity, modifyEntityCounter } from '../../../../engine/index.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { expireSourceNotOnBattlefield, isCreatureNow, mintCreatureTokens } from '../../utils.js';

export const securitron_squadron = {
            id: 'securitron_squadron', name: 'Securitron Squadron', types: ['artifact', 'creature'], manaCost: '1W',
            text: 'Squad {3}. Vigilance. Whenever a creature token you control enters, put a +1/+1 counter on it.',
            subtypes: ['Robot'], power: 2, toughness: 2, vigilance: true,
            multikicker: '3',
            triggers: {
                squad: {
                    on: 'PERMANENT_ENTERED',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        if ((action.payload?.entityId as string | undefined) !== self.id) return [];
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)!.playerId!;
                        const kicks = (self.counters?.x as number | undefined) ?? 0;
                        return kicks > 0 ? mintCreatureTokens(state, 'securitron_squadron', controller, kicks, { uniq: index }) : [];
                    },
                },
                upgrade: {
                    on: 'PERMANENT_ENTERED',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, _index) => {
                        const enteredId = action.payload?.entityId as string | undefined;
                        if (!enteredId || enteredId === self.id) return [];
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller) return [];
                        const entered = (state.fields.battlefield[controller] || []).find(c => c.id === enteredId);
                        if (!entered || entered.isToken !== true || !isCreatureNow(state, entered)) return [];
                        return [modifyEntityCounter({ entityId: enteredId, counterKey: 'plus1', operation: 'add', value: 1 })];
                    },
                },
            },
        } satisfies MtgCardDef;
