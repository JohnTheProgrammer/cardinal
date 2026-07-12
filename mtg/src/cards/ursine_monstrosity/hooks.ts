/** Bespoke hooks for ursine_monstrosity — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity } from '@cardinal/engine/engine/index.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields, abilityTemplateId } from '../../types.js';
import { cardTypeCountInGraveyards, expireSourceNotOnBattlefield, mintAbilityOnStack, registerModifier } from '../../utils.js';
import { moveEntity } from '../../writes.js';

export const triggers: NonNullable<MtgCardDef['triggers']> = {
                // Mint a stack ability so the self-mill's top-of-library read
                // happens at RESOLUTION against LIVE state (CR 603.3). Two
                // Monstrosities firing off ONE COMBAT_BEGAN mint two abilities
                // that resolve one at a time, each reading the then-current top,
                // so they mill two DISTINCT cards (a fire-time `deck[0]` read
                // against one shared snapshot captured — and re-milled — the same
                // card twice, a no-op the second time).
                maul: {
                    on: 'COMBAT_BEGAN',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller || action.payload?.playerId !== controller) return [];
                        return mintAbilityOnStack(state, abilityTemplateId('ursine_monstrosity', 'maul_resolve'), self.id, controller, [], index);
                    },
                },
            };

export const abilities: NonNullable<MtgCardDef['abilities']> = {
                maul_resolve: {
                    name: 'Ursine Monstrosity: mill a card, gain indestructible and the graveyard-scaling buff',
                    activated: false,
                    resolveEffect: (state, instance, controllerId) => {
                        const controller = (instance.counters?.controller as string | undefined) ?? controllerId;
                        const source = instance.counters?.source as string | undefined;
                        if (!controller || !source) return [];
                        const top = (state.fields.deck[controller] || [])[0];
                        return [
                            ...(top ? [moveEntity({ entityId: top.id, toField: 'graveyard', toPlayerId: (top.owner as string | undefined) ?? controller })] : []),
                            ...registerModifier(state, { key: 'feral', sourceTemplateId: 'ursine_monstrosity', sourceInstanceId: source, targetId: source }),
                        ];
                    },
                },
            };

export const modifiers: NonNullable<MtgCardDef['modifiers']> = {
                feral: {
                    untilEndOfTurn: true,
                    layer: '7c',
                    calculatePower: (base, state, target) => {
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, target.id)?.playerId;
                        return base + (controller ? cardTypeCountInGraveyards(state, [controller]) : 0);
                    },
                    calculateToughness: (base, state, target) => {
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, target.id)?.playerId;
                        return base + (controller ? cardTypeCountInGraveyards(state, [controller]) : 0);
                    },
                    grantKeywords: ['indestructible', 'mustAttack'],
                },
            };
