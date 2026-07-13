/** Bespoke hooks for adeline — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity, getCardBehavior } from '@cardinal/engine/engine/index.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { expireSourceNotOnBattlefield, mintCreatureTokens } from '../../utils.js';

export const modifiers: NonNullable<MtgCardDef['modifiers']> = {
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
            };

export const triggers: NonNullable<MtgCardDef['triggers']> = {
                muster: {
                    on: 'DECLARE_ATTACKERS',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller || action.playerId !== controller) return [];
                        // "…for each opponent, … attacking THAT PLAYER or a
                        // planeswalker they control" — a SPECIFIED aim (user
                        // rules note, batch 13): the objective pick is that
                        // opponent + their planeswalkers only. 2-player: one
                        // token, one opponent.
                        const opp = state.players.find(p => p !== controller)!;
                        return mintCreatureTokens(state, 'human_token', controller, 1, { uniq: index,
                            enterCounters: { tapped: true, attacking: true, attackTarget: '' },
                            aimSpec: { player: opp },
                        });
                    },
                },
            };
