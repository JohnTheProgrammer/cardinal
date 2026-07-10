import { findEntity, modifyEntityCounter } from '../../../../engine/index.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { expireSourceNotOnBattlefield, impulseExile } from '../../utils.js';

/** Laelia — attack impulse from your own library + a coupled +1/+1
         *  (the "cards exiled from your library/graveyard → counter" clause,
         *  approximated to its own self-exile since no zone-exile event exists). */
export const laelia_the_blade_reforged = {
            id: 'laelia_the_blade_reforged', name: 'Laelia, the Blade Reforged', types: ['creature'], manaCost: '2R',
            text: 'Haste\nWhenever Laelia attacks, exile the top card of your library. You may play that card this turn.\nWhenever one or more cards are put into exile from your library and/or your graveyard, put a +1/+1 counter on Laelia.',
            supertypes: ['Legendary'], subtypes: ['Spirit', 'Warrior'], power: 2, toughness: 2, haste: true,
            triggers: {
                charge: {
                    on: 'DECLARE_ATTACKERS',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, _index) => {
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller || !((action.payload?.attackerIds as string[] | undefined) ?? []).includes(self.id)) return [];
                        const top = (state.fields.deck[controller] || [])[0];
                        if (!top) return [];
                        return [
                            ...impulseExile(state, top.id, controller),
                            modifyEntityCounter({ entityId: self.id, counterKey: 'plus1', operation: 'add', value: 1 }),
                        ];
                    },
                },
            },
        } satisfies MtgCardDef;
