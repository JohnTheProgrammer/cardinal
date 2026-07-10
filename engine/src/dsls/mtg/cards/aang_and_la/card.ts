import { findEntity, modifyEntityCounter } from '../../../../engine/index.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { expireSourceNotOnBattlefield, isCreatureNow } from '../../utils.js';

export const aang_and_la = {
            id: 'aang_and_la', name: "Aang and La, Ocean's Fury", types: ['creature'],
            text: 'Reach, trample\nWhenever Aang and La attack, put a +1/+1 counter on each tapped creature you control.',
            supertypes: ['Legendary'], subtypes: ['Avatar', 'Spirit', 'Ally'], colors: ['W', 'U'], power: 5, toughness: 5,
            reach: true, trample: true,
            triggers: {
                tide: {
                    on: 'DECLARE_ATTACKERS',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, _index) => {
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller || action.playerId !== controller) return [];
                        if (!((action.payload?.attackerIds as string[] | undefined) ?? []).includes(self.id)) return [];
                        // Snapshot semantics: attackers just tapped in this very
                        // action's batch, so they count.
                        return (state.fields.battlefield[controller] || [])
                            .filter(c => isCreatureNow(state, c) && c.counters?.tapped === true)
                            .map(c => modifyEntityCounter({ entityId: c.id, counterKey: 'plus1', operation: 'add', value: 1 }));
                    },
                },
            },
        } satisfies MtgCardDef;
