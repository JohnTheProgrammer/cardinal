import { findEntity, getCardBehavior, revealEntity } from '../../../../engine/index.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { cardTypeCountInGraveyards, expireSourceNotOnBattlefield, postChoice } from '../../utils.js';

/** Dragon's Rage Channeler — surveil on noncreature casts + a delirium
         *  static. Delirium (4+ card types in YOUR graveyard) is expressed as an
         *  aura modifier whose matchTarget gates it live: off → grants nothing,
         *  on → +2/+2, flying, mustAttack (the DECLARE_ATTACKERS check now
         *  honors a modifier-granted mustAttack, not just the printed flag). */
export const dragons_rage_channeler = {
            id: 'dragons_rage_channeler', name: "Dragon's Rage Channeler", types: ['creature'], manaCost: 'R',
            text: 'Whenever you cast a noncreature spell, surveil 1.\nDelirium — As long as there are four or more card types among cards in your graveyard, this creature gets +2/+2, has flying, and attacks each combat if able.',
            subtypes: ['Human', 'Shaman'], power: 1, toughness: 1,
            staticAbilities: ['delirium'],
            triggers: {
                spellslinger: {
                    on: 'SPELL_CAST',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller || action.playerId !== controller) return [];
                        const castId = action.payload?.cardId as string | undefined;
                        const cast = castId ? state.fields.stack.find(c => c.id === castId) : undefined;
                        if (!cast || getCardBehavior(getMtgDsl(), cast).types.includes('creature')) return [];
                        const n = Math.min(1, (state.fields.deck[controller] || []).length);
                        if (n === 0) return [];
                        return [
                            revealEntity({ field: 'deck', fieldPlayerId: controller, index: 0, amount: n, toPlayers: [controller] }),
                            ...postChoice(state, 'surveil_bin', controller, { n }, index),
                        ];
                    },
                },
            },
            modifiers: {
                delirium: {
                    aura: true,
                    matchTarget: (state, source, target) => {
                        if (target.id !== source.id) return false;
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, source.id)?.playerId;
                        return !!controller && cardTypeCountInGraveyards(state, [controller]) >= 4;
                    },
                    layer: '7c',
                    calculatePower: (base) => base + 2,
                    calculateToughness: (base) => base + 2,
                    grantKeywords: ['flying', 'mustAttack'],
                },
            },
        } satisfies MtgCardDef;
