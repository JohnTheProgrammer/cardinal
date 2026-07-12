/** Bespoke hooks for dragons_rage_channeler — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity, getCardBehavior, revealEntity } from '@cardinal/engine/engine/index.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { cardTypeCountInGraveyards, expireSourceNotOnBattlefield, postChoice } from '../../utils.js';

export const triggers: NonNullable<MtgCardDef['triggers']> = {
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
            };

export const modifiers: NonNullable<MtgCardDef['modifiers']> = {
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
            };
