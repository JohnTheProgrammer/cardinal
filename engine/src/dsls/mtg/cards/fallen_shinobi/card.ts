import { concealEntity, findEntity, modifyEntityCounter, revealEntity } from '../../../../engine/index.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields, abilityTemplateId } from '../../types.js';
import { expireSourceNotOnBattlefield, mintAbilityOnStack } from '../../utils.js';
import { moveEntity } from '../../writes.js';

/**
         * Fallen Shinobi — {3}{U}{B} Zombie Ninja 5/4:
         *   "Ninjutsu {2}{U}{B}.
         *    Whenever Fallen Shinobi deals combat damage to a player, that player
         *    exiles the top two cards of their library. Until end of turn, you may
         *    play those cards without paying their mana costs."
         *
         * Ninjutsu rides the printed `ninjutsu` field (the NINJUTSU action). The
         * heist trigger observes combat DAMAGE_DEALT to a player (Ragavan's
         * pilfer shape) and impulse-exiles the DEFENDER's top two cards to the
         * CONTROLLER's exile — impulsePlayableBy so lands are playable and the
         * cards are enumerated, plus grantedCastCost '0' so spells cast free via
         * the `granted` method (Dauthi Voidwalker's free-play stamp). Both stamps
         * are single-turn ("until end of turn").
         */
export const fallen_shinobi = {
            id: 'fallen_shinobi', name: 'Fallen Shinobi', types: ['creature'], manaCost: '3UB',
            text: 'Ninjutsu {2}{U}{B} ({2}{U}{B}, Return an unblocked attacker you control to hand: Put this card onto the battlefield from your hand tapped and attacking.)\nWhenever Fallen Shinobi deals combat damage to a player, that player exiles the top two cards of their library. Until end of turn, you may play those cards without paying their mana costs.',
            subtypes: ['Zombie', 'Ninja'], power: 5, toughness: 4,
            ninjutsu: { cost: '2UB' },
            triggers: {
                // Mint a stack ability so the top-two read happens at RESOLUTION
                // against LIVE state (CR 603.3). Two Shinobis hitting in one
                // combat-damage batch mint two abilities that resolve one at a
                // time, each re-reading the defender's top two — so they steal
                // four DISTINCT cards, not the same pair twice (a fire-time slice
                // against one shared snapshot double-read the top).
                heist: {
                    on: 'DAMAGE_DEALT',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        const p = action.payload as { targetId: string; sourceId?: string; combat?: boolean };
                        if (p.sourceId !== self.id || p.combat !== true || !state.players.includes(p.targetId)) return [];
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller) return [];
                        return mintAbilityOnStack(state, abilityTemplateId('fallen_shinobi', 'heist_resolve'), self.id, controller, [], index, { victim: p.targetId });
                    },
                },
            },
            abilities: {
                heist_resolve: {
                    name: 'Fallen Shinobi: exile the top two cards — play them free until end of turn',
                    activated: false,
                    resolveEffect: (state, instance, controllerId) => {
                        const controller = (instance.counters?.controller as string | undefined) ?? controllerId;
                        const victim = instance.counters?.victim as string | undefined;
                        if (!controller || !victim) return [];
                        const top2 = (state.fields.deck[victim] || []).slice(0, 2);
                        if (top2.length === 0) return [];
                        const ids = top2.map(c => c.id);
                        return [
                            revealEntity({ entityIds: ids, toPlayers: 'all' }),
                            ...top2.flatMap(c => [
                                modifyEntityCounter({ entityId: c.id, counterKey: 'impulsePlayableBy', operation: 'set', value: controller }),
                                modifyEntityCounter({ entityId: c.id, counterKey: 'impulseTurn', operation: 'set', value: state.turnState.turnNumber }),
                                modifyEntityCounter({ entityId: c.id, counterKey: 'grantedCastCost', operation: 'set', value: '0' }),
                                modifyEntityCounter({ entityId: c.id, counterKey: 'grantedCastTurn', operation: 'set', value: state.turnState.turnNumber }),
                                moveEntity({ entityId: c.id, toField: 'exile', toPlayerId: controller }),
                            ]),
                            // Exile is public by default, so the moves above already
                            // make these visible to everyone — retract the now-moot
                            // reveals-store records (a no-op for visibility, tidy for
                            // the reveals store).
                            concealEntity({ entityIds: ids }),
                        ];
                    },
                },
            },
        } satisfies MtgCardDef;
