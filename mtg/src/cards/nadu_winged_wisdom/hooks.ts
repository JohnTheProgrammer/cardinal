/** Bespoke hooks for nadu_winged_wisdom — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { concealEntity, findEntity, getCardBehavior, modifyEntityCounter, revealEntity } from '@cardinal/engine/engine/index.js';
import { GameAction } from '@cardinal/engine/engine/types.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { becameTargeted, enterBattlefield, expireSourceNotOnBattlefield, isCreatureNow } from '../../utils.js';
import { moveEntity } from '../../writes.js';

export const triggers: NonNullable<MtgCardDef['triggers']> = {
                wisdom: {
                    on: ['SPELL_CAST', 'ACTIVATE_ABILITY', 'ABILITY_TARGETED'],
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action) => {
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller) return [];
                        // ANY targeting of a creature you control; then the
                        // 2/turn-per-creature cap, in target order.
                        const qualifying = becameTargeted(state, self, action, {
                            match: (s, id, ctrl) => {
                                const c = (s.fields.battlefield[ctrl] || []).find(x => x.id === id);
                                return !!c && isCreatureNow(s, c);
                            },
                        })
                            .map(id => (state.fields.battlefield[controller] || []).find(c => c.id === id)!)
                            .filter(c => ((c.counters?.activations_nadu as number | undefined) ?? 0) < 2);
                        if (qualifying.length === 0) return [];
                        const deck = state.fields.deck[controller] || [];
                        const actions: GameAction[] = [];
                        qualifying.forEach((creature, i) => {
                            actions.push(modifyEntityCounter({ entityId: creature.id, counterKey: 'activations_nadu', operation: 'add', value: 1 }));
                            const card = deck[i];
                            if (!card) return; // library exhausted — the reveal simply finds nothing
                            actions.push(revealEntity({ field: 'deck', fieldPlayerId: controller, index: i, amount: 1, toPlayers: state.players }));
                            if (getCardBehavior(getMtgDsl(), card).types.includes('land')) {
                                actions.push(...enterBattlefield(state, card, controller));
                            } else {
                                actions.push(moveEntity({ entityId: card.id, toField: 'hand', toPlayerId: controller }));
                                // The nonland branch's card sits in (private) hand —
                                // retract the reveal or it stays known to every
                                // player forever (a standing leak). The land branch
                                // is moot (battlefield is public).
                                actions.push(concealEntity({ entityIds: [card.id] }));
                            }
                        });
                        return actions;
                    },
                },
            };
