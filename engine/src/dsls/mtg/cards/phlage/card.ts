import { findEntity, getCardBehavior } from '../../../../engine/index.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields, abilityTemplateId, choiceTemplateId } from '../../types.js';
import { chosenMethod, expireSourceNotOnBattlefield, gainLife, mintAbilityOnStack, postChoice, targetCreatureOrPlayer } from '../../utils.js';

export const phlage = {
            id: 'phlage', name: "Phlage, Titan of Fire's Fury", types: ['creature'], manaCost: '1RW',
            text: 'When Phlage enters, sacrifice it unless it escaped. Whenever Phlage enters or attacks, it deals 3 damage to any target and you gain 3 life. Escape—{R}{R}{W}{W}, Exile five other cards from your graveyard.',
            supertypes: ['Legendary'], subtypes: ['Elder', 'Giant'], power: 6, toughness: 6,
            graveyardCasting: { method: 'escape' },
            alternateCosts: {
                escape: {
                    name: 'Escape — {R}{R}{W}{W}, exile five other cards from your graveyard',
                    cost: { mana: 'RRWW', exileFromGraveyard: { count: 5 } },
                    available: (state, card) => {
                        const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, card.id);
                        return loc?.fieldName === 'graveyard' ? true : 'Escape casts from the graveyard.';
                    },
                },
            },
            triggers: {
                helix: {
                    on: ['PERMANENT_ENTERED', 'DECLARE_ATTACKERS'],
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller) return [];
                        if (action.type === 'PERMANENT_ENTERED' && (action.payload?.entityId as string | undefined) !== self.id) return [];
                        if (action.type === 'DECLARE_ATTACKERS'
                            && !((action.payload?.attackerIds as string[] | undefined) ?? []).includes(self.id)) return [];
                        return postChoice(state, choiceTemplateId('phlage', 'aim'), controller, { source: self.id }, index);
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
                        return mintAbilityOnStack(state, abilityTemplateId('phlage', 'sacrifice'), self.id, controller, [], index);
                    },
                },
            },
            choices: {
                aim: {
                    name: 'Phlage: deal 3 damage to any target (you gain 3 life)',
                    validateAnswer: (state, _choice, answer) => {
                        const t = (answer as { target?: unknown })?.target;
                        if (typeof t !== 'string') return 'Answer must be { target: <creature, planeswalker or player id> }.';
                        if (state.players.includes(t)) return true;
                        const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, t);
                        if (loc && loc.fieldName === 'battlefield') {
                            const b = getCardBehavior(getMtgDsl(), loc.entity as MtgCardInstance);
                            if (b.types.includes('creature') || b.types.includes('planeswalker')) return true;
                        }
                        return `'${t}' is not a legal target.`;
                    },
                    resolveChoice: (state, choice, answer, chooserId) =>
                        mintAbilityOnStack(state, abilityTemplateId('phlage', 'helix_hit'),
                            choice.counters!.source as string, chooserId,
                            [(answer as { target: string }).target], choice.id),
                },
            },
            abilities: {
                helix_hit: {
                    name: "Phlage, Titan of Fire's Fury: 3 damage to the chosen target, you gain 3 life",
                    activated: false,
                    validateTargets: targetCreatureOrPlayer,
                    resolveEffect: (state, instance, controllerId, targets) => [
                        { type: 'DAMAGE_TARGET', payload: { targetId: targets[0]!, amount: 3, sourceId: instance.counters?.source } },
                        ...gainLife(state, controllerId, 3),
                    ],
                },
                sacrifice: {
                    activated: false,
                    resolveEffect: (state, instance, _c, _targets) => {
                        const source = instance.counters?.source as string;
                        const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, source);
                        if (!loc || loc.fieldName !== 'battlefield') return [];
                        return [{ type: 'CREATURE_DIED', payload: { entityId: source, toZone: 'graveyard', controllerId: loc.playerId!, permanentType: 'creature' } }];
                    },
                },
            },
        } satisfies MtgCardDef;
