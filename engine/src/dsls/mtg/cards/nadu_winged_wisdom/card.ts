import { concealEntity, findEntity, getCardBehavior, modifyEntityCounter, revealEntity } from '../../../../engine/index.js';
import { GameAction } from '../../../../engine/types.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { becameTargeted, enterBattlefield, expireSourceNotOnBattlefield, isCreatureNow } from '../../utils.js';
import { moveEntity } from '../../writes.js';

/**
         * Nadu, Winged Wisdom — {1}{G}{U} 3/4 Legendary Bird Wizard (flying).
         * "Creatures you control have: whenever this creature becomes the target
         * of a spell or ability, reveal the top card of your library — a land
         * enters the battlefield, else it goes to your hand; triggers only twice
         * each turn." Modeled as a GLOBAL trigger on Nadu (functionally faithful:
         * the granted ability only exists while Nadu is on the battlefield) over
         * the Leovold event set (SPELL_CAST / ACTIVATE_ABILITY / ABILITY_TARGETED)
         * — but WITHOUT Leovold's opponent-only filter (ANY targeting, yours
         * included, is what makes Nadu combo). The twice-per-turn-per-creature cap
         * rides an `activations_nadu` counter (the `activations_` prefix is swept
         * to 0 each turn at cleanup, exactly like Emberheart's Valiant latch). One
         * event may target several of your creatures: each DISTINCT one under its
         * cap consumes the NEXT library card (deck[i] by qualifying index) so the
         * reveals stay sequential under a single snapshot — sibling moves of
         * distinct card ids never collide.
         */
export const nadu_winged_wisdom = {
            id: 'nadu_winged_wisdom', name: 'Nadu, Winged Wisdom', types: ['creature'], manaCost: '1GU',
            text: 'Flying\nCreatures you control have "Whenever this creature becomes the target of a spell or ability, reveal the top card of your library. If it\'s a land card, put it onto the battlefield. Otherwise, put it into your hand. This ability triggers only twice each turn."',
            supertypes: ['Legendary'], colors: ['G', 'U'], subtypes: ['Bird', 'Wizard'],
            power: 3, toughness: 4, flying: true,
            triggers: {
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
            },
        } satisfies MtgCardDef;
