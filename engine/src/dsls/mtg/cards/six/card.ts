import { findEntity, revealEntity } from '../../../../engine/index.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { expireSourceNotOnBattlefield, postChoice } from '../../utils.js';

/**
         * Six — {2}{G} 2/4 Legendary Treefolk, Reach. Attack trigger mills three
         * and lets you pull a land into hand (the Town Greeter reveal-top +
         * `dig_bin` filter 'land' pattern: take one land to hand, bin the rest —
         * net-equivalent to "mill 3, take a land from among them"). Static grant:
         * `grantsRetracePermanents` def flag — during your turn, nonland permanent
         * cards in your graveyard have retrace (method 'retrace' = own mana cost +
         * discard a land, the existing Wrenn-emblem cost), enabled in
         * locateCastableCard while you control Six.
         */
export const six = {
            id: 'six', name: 'Six', types: ['creature'], manaCost: '2G',
            text: 'Reach\nWhenever Six attacks, mill three cards. You may put a land card from among them into your hand.\nDuring your turn, nonland permanent cards in your graveyard have retrace. (You may cast permanent cards from your graveyard by discarding a land card in addition to paying their other costs.)',
            supertypes: ['Legendary'], colors: ['G'], subtypes: ['Treefolk'], power: 2, toughness: 4, reach: true,
            grantsRetracePermanents: true,
            triggers: {
                forage: {
                    on: 'DECLARE_ATTACKERS',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        if (!((action.payload?.attackerIds as string[] | undefined) ?? []).includes(self.id)) return [];
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller) return [];
                        const top = (state.fields.deck[controller] || []).slice(0, 3);
                        if (top.length === 0) return [];
                        return [
                            revealEntity({ field: 'deck', fieldPlayerId: controller, index: 0, amount: top.length, toPlayers: 'all' }),
                            ...postChoice(state, 'dig_bin', controller, { ids: top.map(c => c.id).join(','), filter: 'land', bonus: '' }, index),
                        ];
                    },
                },
            },
        } satisfies MtgCardDef;
