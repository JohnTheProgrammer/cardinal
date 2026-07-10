import { findEntity, getCardBehavior } from '../../../../engine/index.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { expireSourceNotOnBattlefield, mintCreatureTokens } from '../../utils.js';

export const adeline = {
            id: 'adeline', name: 'Adeline, Resplendent Cathar', types: ['creature'], manaCost: '1WW',
            text: "Vigilance. Adeline's power is equal to the number of creatures you control. Whenever you attack, for each opponent, create a 1/1 white Human creature token that's tapped and attacking that player or a planeswalker they control.",
            supertypes: ['Legendary'], subtypes: ['Human', 'Knight'],
            power: 0, toughness: 4, vigilance: true,
            staticAbilities: ['cathar_count'],
            modifiers: {
                // CDA: power = your creature count (sets base, Haughty Djinn
                // precedent — registered earliest, so 7a-before-7c holds).
                cathar_count: {
                    layer: '7a',
                    calculatePower: (_base, state, target) => {
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, target.id)?.playerId;
                        if (!controller) return 0;
                        return (state.fields.battlefield[controller] || [])
                            .filter(c => getCardBehavior(getMtgDsl(), c).types.includes('creature')).length;
                    },
                },
            },
            triggers: {
                muster: {
                    on: 'DECLARE_ATTACKERS',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller || action.playerId !== controller) return [];
                        // 2-player: one token per (single) opponent, entering
                        // tapped and attacking the defending player.
                        return mintCreatureTokens(state, 'human_token', controller, 1, { uniq: index,
                            enterCounters: { tapped: true, attacking: true, attackTarget: '' },
                        });
                    },
                },
            },
        } satisfies MtgCardDef;
