import { findEntity, revealEntity } from '../../../../engine/index.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields, abilityTemplateId, choiceTemplateId } from '../../types.js';
import { chosenMethod, expireSourceNotOnBattlefield, mintAbilityOnStack, postChoice } from '../../utils.js';

export const grief = {
            id: 'grief', name: 'Grief', types: ['creature'], manaCost: '2BB',
            text: 'Menace. When this creature enters, target opponent reveals their hand. You choose a nonland card from it. That player discards that card. Evoke—Exile a black card from your hand.',
            subtypes: ['Elemental', 'Incarnation'], power: 3, toughness: 2, menace: true,
            alternateCosts: {
                evoke: { name: 'Evoke — exile a black card from your hand', cost: { exileFromHand: { colors: ['B'], count: 1 } } },
            },
            triggers: {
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
            },
            abilities: {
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
            },
        } satisfies MtgCardDef;
