/** Bespoke hooks for grief — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity, revealEntity } from '@cardinal/engine/engine/index.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields, abilityTemplateId, choiceTemplateId } from '../../types.js';
import { chosenMethod, expireSourceNotOnBattlefield, mintAbilityOnStack, postChoice } from '../../utils.js';

export const triggers: NonNullable<MtgCardDef['triggers']> = {
                etb_seize: {
                    on: 'PERMANENT_ENTERED',
                    label: 'target opponent discards a card you choose',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        if ((action.payload?.entityId as string | undefined) !== self.id) return [];
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller) return [];
                        const opp = state.players.find(p => p !== controller);
                        if (!opp) return [];
                        return [
                            ...(state.fields.hand[opp] || []).map(c => revealEntity({ entityIds: [c.id], toPlayers: [controller] })),
                            ...postChoice(state, choiceTemplateId('duress', 'pick'), controller, { victim: opp, filter: 'nonland' }, index),
                        ];
                    },
                },
                evoke_sac: {
                    on: 'PERMANENT_ENTERED',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        if ((action.payload?.entityId as string | undefined) !== self.id) return [];
                        if (chosenMethod(self) !== 'evoke') return [];
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller) return [];
                        return mintAbilityOnStack(state, abilityTemplateId('grief', 'sacrifice'), self.id, controller, [], index);
                    },
                },
            };

export const abilities: NonNullable<MtgCardDef['abilities']> = {
                sacrifice: {
                    activated: false,
                    name: 'Evoke: sacrifice this creature',
                    resolveEffect: (state, instance, _c, _targets) => {
                        const source = instance.counters?.source as string;
                        const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, source);
                        if (!loc || loc.fieldName !== 'battlefield') return [];
                        return [{ type: 'CREATURE_DIED', payload: { entityId: source, toZone: 'graveyard', controllerId: loc.playerId!, permanentType: 'creature' } }];
                    },
                },
            };
