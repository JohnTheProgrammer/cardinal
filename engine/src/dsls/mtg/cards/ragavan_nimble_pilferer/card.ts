import { addEffect, findEntity, modifyEntityCounter, removeEffect } from '../../../../engine/index.js';
import { mintFromSeq } from '../../../shared.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields, abilityTemplateId } from '../../types.js';
import { chosenMethod, expireSourceNotOnBattlefield, mintAbilityOnStack, mintCreatureTokens, registerModifier } from '../../utils.js';
import { moveEntity } from '../../writes.js';

/** Ragavan — combat-damage Treasure + impulse from the DAMAGED player's
         *  library (played by Ragavan's controller: impulsePlayableBy stamp
         *  overrides ownership), plus dash (the Death-Greeter shape). */
export const ragavan_nimble_pilferer = {
            id: 'ragavan_nimble_pilferer', name: 'Ragavan, Nimble Pilferer', types: ['creature'], manaCost: 'R',
            text: "Whenever Ragavan deals combat damage to a player, create a Treasure token and exile the top card of that player's library. Until end of turn, you may cast that card.\nDash {1}{R}",
            supertypes: ['Legendary'], subtypes: ['Monkey', 'Pirate'], power: 2, toughness: 1,
            alternateCosts: {
                dash: { name: 'Dash {1}{R}', cost: { mana: '1R' } },
            },
            triggers: {
                // Mint a stack ability so the top-of-library read resolves against
                // LIVE state (CR 603.3). Two Ragavans hitting in one combat-damage
                // batch mint two abilities that resolve one at a time, each
                // impulsing the then-current top — distinct cards, not the same one
                // twice (a fire-time `deck[0]` read against one shared snapshot).
                pilfer: {
                    on: 'DAMAGE_DEALT',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        const p = action.payload as { targetId: string; sourceId?: string; combat?: boolean };
                        if (p.sourceId !== self.id || p.combat !== true || !state.players.includes(p.targetId)) return [];
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller) return [];
                        return mintAbilityOnStack(state, abilityTemplateId('ragavan_nimble_pilferer', 'pilfer_resolve'), self.id, controller, [], index, { victim: p.targetId });
                    },
                },
                dashed: {
                    on: 'PERMANENT_ENTERED',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, _index) => {
                        if ((action.payload?.entityId as string | undefined) !== self.id) return [];
                        if (chosenMethod(self as MtgCardInstance) !== 'dash') return [];
                        const { base: seq, bump } = mintFromSeq(state);
                        return [
                            ...registerModifier(state, { key: 'dashing', sourceTemplateId: 'ragavan_nimble_pilferer', sourceInstanceId: self.id, targetId: self.id }),
                            bump,
                            addEffect({ effect: {
                                instanceId: `dash_return_${self.id}_${seq}`,
                                sourceInstanceId: self.id, sourceTemplateId: 'ragavan_nimble_pilferer',
                                kind: 'trigger', key: 'dash_return', order: 0,
                            } }),
                        ];
                    },
                },
                dash_return: {
                    on: 'END_STEP_BEGAN',
                    dynamicOnly: true,
                    handle: (state, self, _action, _index) => {
                        const row = (state.effects ?? []).find(e => e.key === 'dash_return' && e.sourceInstanceId === self.id);
                        if (!row) return [];
                        const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id);
                        return [
                            removeEffect({ instanceId: row.instanceId }),
                            ...(loc && loc.fieldName === 'battlefield'
                                ? [moveEntity({ entityId: self.id, toField: 'hand', toPlayerId: ((self as MtgCardInstance).owner as string | undefined) ?? loc.playerId! })]
                                : []),
                        ];
                    },
                },
            },
            abilities: {
                pilfer_resolve: {
                    name: 'Ragavan, Nimble Pilferer: create a Treasure, impulse-exile the top card of their library',
                    activated: false,
                    resolveEffect: (state, instance, controllerId) => {
                        const controller = (instance.counters?.controller as string | undefined) ?? controllerId;
                        const victim = instance.counters?.victim as string | undefined;
                        if (!controller || !victim) return [];
                        const top = (state.fields.deck[victim] || [])[0];
                        return [
                            ...mintCreatureTokens(state, 'treasure_token', controller, 1, { uniq: instance.id }),
                            ...(top ? [
                                modifyEntityCounter({ entityId: top.id, counterKey: 'impulsePlayableBy', operation: 'set', value: controller }),
                                modifyEntityCounter({ entityId: top.id, counterKey: 'impulseTurn', operation: 'set', value: state.turnState.turnNumber }),
                                // Owner's (victim's) exile pile — impulsePlayableBy above lets
                                // Ragavan's controller cast it across the owner boundary.
                                moveEntity({ entityId: top.id, toField: 'exile', toPlayerId: victim }),
                            ] : []),
                        ];
                    },
                },
            },
            modifiers: {
                dashing: { grantKeywords: ['haste'] },
            },
        } satisfies MtgCardDef;
