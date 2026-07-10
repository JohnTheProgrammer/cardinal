import { findEntity, getCardBehavior } from '../../../../engine/index.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields, abilityTemplateId, choiceTemplateId } from '../../types.js';
import { chosenMethod, enterBattlefield, expireSourceNotOnBattlefield, gainLife, mintAbilityOnStack, postChoice } from '../../utils.js';

export const uro = {
            id: 'uro', name: "Uro, Titan of Nature's Wrath", types: ['creature'], manaCost: '1GU',
            text: 'When Uro enters, sacrifice it unless it escaped. Whenever Uro enters or attacks, you gain 3 life and draw a card, then you may put a land card from your hand onto the battlefield. Escape—{G}{G}{U}{U}, Exile five other cards from your graveyard.',
            supertypes: ['Legendary'], subtypes: ['Elder', 'Giant'], power: 6, toughness: 6,
            graveyardCasting: { method: 'escape' },
            alternateCosts: {
                escape: {
                    name: 'Escape — {G}{G}{U}{U}, exile five other cards from your graveyard',
                    cost: { mana: 'GGUU', exileFromGraveyard: { count: 5 } },
                    available: (state, card) => {
                        const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, card.id);
                        return loc?.fieldName === 'graveyard' ? true : 'Escape casts from the graveyard.';
                    },
                },
            },
            triggers: {
                titan_gift: {
                    on: ['PERMANENT_ENTERED', 'DECLARE_ATTACKERS'],
                    label: 'gain 3 life, draw a card, then play a land',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller) return [];
                        if (action.type === 'PERMANENT_ENTERED' && (action.payload?.entityId as string | undefined) !== self.id) return [];
                        if (action.type === 'DECLARE_ATTACKERS'
                            && !((action.payload?.attackerIds as string[] | undefined) ?? []).includes(self.id)) return [];
                        return [
                            ...gainLife(state, controller, 3),
                            { type: 'DRAW_CARD', payload: { playerId: controller } },
                            ...postChoice(state, choiceTemplateId('uro', 'landfall'), controller, {}, index),
                        ];
                    },
                },
                escape_or_die: {
                    on: 'PERMANENT_ENTERED',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        if ((action.payload?.entityId as string | undefined) !== self.id) return [];
                        if (chosenMethod(self) === 'escape') return [];
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller) return [];
                        return mintAbilityOnStack(state, abilityTemplateId('uro', 'sacrifice'), self.id, controller, [], index);
                    },
                },
            },
            choices: {
                landfall: {
                    name: 'Uro: put a land from your hand onto the battlefield? (or decline)',
                    validateAnswer: (state, _choice, answer, chooserId) => {
                        const t = (answer as { land?: unknown })?.land;
                        if (t === null || t === undefined) return true;
                        if (typeof t !== 'string') return 'Answer must be { land: <hand card id> } or { land: null }.';
                        const card = (state.fields.hand[chooserId] || []).find(c => c.id === t);
                        if (!card || !getCardBehavior(getMtgDsl(), card).types.includes('land')) {
                            return `'${t}' is not a land card in your hand.`;
                        }
                        return true;
                    },
                    resolveChoice: (state, _choice, answer, chooserId) => {
                        const t = (answer as { land?: string | null }).land;
                        if (!t) return [];
                        const card = (state.fields.hand[chooserId] || []).find(c => c.id === t);
                        return card ? enterBattlefield(state, card, chooserId) : [];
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
