import { findEntity, modifyEntityCounter } from '../../../../engine/index.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields, abilityTemplateId } from '../../types.js';
import { expireSourceNotOnBattlefield, mintAbilityOnStack } from '../../utils.js';
import { moveEntity } from '../../writes.js';

/** Robber of the Rich — attack impulse from the defender's library when
         *  they're hand-flooded. The "during any turn you attacked with a
         *  Rogue" window is satisfied here (Robber is a Rogue and is attacking),
         *  so the standard impulseTurn stamp opens it this turn. The "spend mana
         *  as any color" rider is not modeled (minor pricing approximation).
         *
         *  Which card is stolen is read at RESOLUTION (a stacked `heist`
         *  ability), NOT at trigger time. Two Robbers attacking the same flooded
         *  opponent fire two `heist` triggers off one DECLARE_ATTACKERS; each
         *  resolves separately, so the second reads the NEW library top and they
         *  steal DISTINCT cards. Baking the specific top-card id into the trigger
         *  handle (the impulse-family default) makes both firings grab the same
         *  card — the spec §4.1a simultaneity trap. */
export const robber_of_the_rich = {
            id: 'robber_of_the_rich', name: 'Robber of the Rich', types: ['creature'], manaCost: '1R',
            text: 'Reach, haste\nWhenever this creature attacks, if defending player has more cards in hand than you, exile the top card of their library. During any turn you attacked with a Rogue, you may cast that card and you may spend mana as though it were mana of any color to cast that spell.',
            subtypes: ['Human', 'Archer', 'Rogue'], power: 2, toughness: 2, reach: true, haste: true,
            triggers: {
                heist: {
                    on: 'DECLARE_ATTACKERS',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        if (!((action.payload?.attackerIds as string[] | undefined) ?? []).includes(self.id)) return [];
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller) return [];
                        const defender = state.players.find(p => p !== controller);
                        if (!defender) return [];
                        // Intervening-if, checked on the trigger. The specific card
                        // to steal is deferred to the ability's resolution below.
                        if ((state.fields.hand[defender] || []).length <= (state.fields.hand[controller] || []).length) return [];
                        if (!((state.fields.deck[defender] || [])[0])) return [];
                        return mintAbilityOnStack(state, abilityTemplateId('robber_of_the_rich', 'heist'), self.id, controller, [], index);
                    },
                },
            },
            abilities: {
                heist: {
                    activated: false,
                    resolveEffect: (state, instance) => {
                        const controller = instance.counters?.controller as string | undefined;
                        if (!controller) return [];
                        const defender = state.players.find(p => p !== controller);
                        if (!defender) return [];
                        // Read the library top NOW (resolution), so sibling firings
                        // take successive cards instead of colliding on one.
                        const top = (state.fields.deck[defender] || [])[0];
                        if (!top) return [];
                        return [
                            modifyEntityCounter({ entityId: top.id, counterKey: 'impulsePlayableBy', operation: 'set', value: controller }),
                            modifyEntityCounter({ entityId: top.id, counterKey: 'impulseTurn', operation: 'set', value: state.turnState.turnNumber }),
                            // Owner's (defender's) exile pile — the impulsePlayableBy stamp
                            // lets Robber's controller cast it across the owner boundary.
                            moveEntity({ entityId: top.id, toField: 'exile', toPlayerId: defender }),
                        ];
                    },
                },
            },
        } satisfies MtgCardDef;
