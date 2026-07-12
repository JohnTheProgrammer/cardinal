/** Bespoke hooks for psychic_frog — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity, modifyEntityCounter } from '@cardinal/engine/engine/index.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields, abilityTemplateId } from '../../types.js';
import { currentTypes, expireSourceNotOnBattlefield, mintAbilityOnStack, registerModifier } from '../../utils.js';

export const triggers: NonNullable<MtgCardDef['triggers']> = {
                // Stacked, not reflexive: two frogs dealing combat damage in
                // one step each draw SEPARATELY (sibling reflexive draws read
                // the same top card — the simultaneity law, spec §4.1).
                pilfer: {
                    on: 'DAMAGE_DEALT',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        const p = action.payload as { targetId: string; sourceId?: string; combat?: boolean };
                        if (p.sourceId !== self.id || p.combat !== true) return [];
                        const toPlayer = state.players.includes(p.targetId);
                        const loc = toPlayer ? null : findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, p.targetId);
                        const toPw = !!loc && loc.fieldName === 'battlefield'
                            && currentTypes(state, loc.entity as MtgCardInstance).includes('planeswalker');
                        if (!toPlayer && !toPw) return [];
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        return controller ? mintAbilityOnStack(state, abilityTemplateId('psychic_frog', 'pilfer_draw'), self.id, controller, [], index) : [];
                    },
                },
            };

export const abilities: NonNullable<MtgCardDef['abilities']> = {
                pilfer_draw: {
                    name: 'Psychic Frog: draw a card',
                    activated: false,
                    resolveEffect: (state, instance) => {
                        const controller = (instance.counters?.controller as string | undefined) ?? state.turnState.activePlayerId!;
                        return [{ type: 'DRAW_CARD', payload: { playerId: controller } }];
                    },
                },
                gorge: {
                    name: 'Psychic Frog: discard a card, put a +1/+1 counter on it',
                    costComponents: { discard: { count: 1 } },
                    resolveEffect: (state, instance, _c, _t) => {
                        const source = instance.counters?.source as string | undefined;
                        return source && findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, source)
                            ? [modifyEntityCounter({ entityId: source, counterKey: 'plus1', operation: 'add', value: 1 })]
                            : [];
                    },
                },
                slip: {
                    name: 'Psychic Frog: exile three cards from your graveyard, gains flying',
                    costComponents: { exileFromGraveyard: { count: 3 } },
                    resolveEffect: (state, instance, _c, _t) => {
                        const source = instance.counters?.source as string | undefined;
                        return source
                            ? registerModifier(state, { key: 'frog_flight', sourceTemplateId: 'psychic_frog', sourceInstanceId: source, targetId: source })
                            : [];
                    },
                },
            };
