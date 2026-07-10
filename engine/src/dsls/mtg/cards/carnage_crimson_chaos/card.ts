import { addTrigger, findEntity, getCardBehavior, modifyEntityCounter } from '../../../../engine/index.js';
import { mintFromSeq } from '../../../shared.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields, abilityTemplateId, choiceTemplateId } from '../../types.js';
import { enterBattlefield, manaValue, mintAbilityOnStack, postChoice, stampTriggerTargets } from '../../utils.js';

/**
         * Carnage, Crimson Chaos — {2}{B}{R} 4/3 Legendary, Trample. ETB returns
         * a target creature card MV≤3 from your graveyard to the battlefield and
         * grants it TWO abilities: "attacks each combat if able" (a mustAttack
         * keyword counter — hasKeyword folds `<keyword>Counter`) and "when this
         * creature deals combat damage to a player, sacrifice it" (a dynamicOnly
         * DAMAGE_DEALT trigger registered ONTO the reanimated creature via
         * addTrigger with sourceInstanceId=target — the shallowGraveActions /
         * flickerwisp granted-trigger pattern). Mayhem {B}{R}: a graveyardCasting
         * method gated on `discardedOnTurn` (stamped at the graveyard-arrival
         * chokepoint when the pre-move zone was the hand), no exile destination —
         * the card is cast directly from the graveyard (distinct from madness).
         */
export const carnage_crimson_chaos = {
            id: 'carnage_crimson_chaos', name: 'Carnage, Crimson Chaos', types: ['creature'], manaCost: '2BR',
            text: 'Trample\nWhen Carnage enters, return target creature card with mana value 3 or less from your graveyard to the battlefield. It gains "This creature attacks each combat if able" and "When this creature deals combat damage to a player, sacrifice it."\nMayhem {B}{R} (You may cast this card from your graveyard for its mayhem cost if you discarded it this turn. Timing rules still apply.)',
            supertypes: ['Legendary'], colors: ['B', 'R'], subtypes: ['Symbiote', 'Villain'], power: 4, toughness: 3, trample: true,
            graveyardCasting: { method: 'mayhem' },
            alternateCosts: {
                mayhem: {
                    name: 'Mayhem {B}{R}', cost: { mana: 'BR' },
                    available: (state, card) => {
                        const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, card.id);
                        if (loc?.fieldName !== 'graveyard') return 'Mayhem casts from the graveyard.';
                        return (card.counters?.discardedOnTurn as number | undefined) === state.turnState.turnNumber
                            ? true : 'Mayhem is only available if you discarded this card this turn.';
                    },
                },
            },
            triggers: {
                incarnate: {
                    on: 'PERMANENT_ENTERED',
                    handle: (state, self, action, index) => {
                        if ((action.payload?.entityId as string | undefined) !== self.id) return [];
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller) return [];
                        const hasTarget = (state.fields.graveyard[controller] || []).some(c =>
                            getCardBehavior(getMtgDsl(), c).types.includes('creature') && manaValue(getCardBehavior(getMtgDsl(), c)) <= 3);
                        if (!hasTarget) return []; // mandatory target with none legal → doesn't go on the stack
                        return [
                            ...mintAbilityOnStack(state, abilityTemplateId('carnage_crimson_chaos', 'incarnate'), self.id, controller, [], index, { targetsPending: true }),
                            ...postChoice(state, choiceTemplateId('carnage_crimson_chaos', 'incarnate_target'), controller, {}, self.id),
                        ];
                    },
                },
                // Granted to the reanimated creature (dynamicOnly — registered by
                // the incarnate ability's resolution, bound to the target's id).
                symbiote_sac: {
                    on: 'DAMAGE_DEALT',
                    dynamicOnly: true,
                    handle: (state, self, action) => {
                        const p = action.payload as { targetId: string; sourceId?: string; combat?: boolean };
                        if (p.sourceId !== self.id || p.combat !== true || !state.players.includes(p.targetId)) return [];
                        const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id);
                        if (!loc || loc.fieldName !== 'battlefield') return [];
                        return [{ type: 'CREATURE_DIED', payload: { entityId: self.id, toZone: 'graveyard', controllerId: loc.playerId!, permanentType: 'creature' } }];
                    },
                },
            },
            abilities: {
                incarnate: {
                    activated: false,
                    resolveEffect: (state, instance, controllerId) => {
                        const t = instance.counters?.targets as string | undefined;
                        if (!t) return [];
                        const card = (state.fields.graveyard[controllerId] || []).find(c => c.id === t);
                        if (!card) return []; // target left the graveyard → fizzle
                        const { base: seq, bump } = mintFromSeq(state);
                        return [
                            bump,
                            ...enterBattlefield(state, card, controllerId),
                            // "attacks each combat if able" — mustAttack keyword counter.
                            modifyEntityCounter({ entityId: card.id, counterKey: 'mustAttackCounter', operation: 'set', value: true }),
                            // "when it deals combat damage to a player, sacrifice it".
                            addTrigger({ trigger: {
                                instanceId: `carnage_sac_${card.id}_${seq}`,
                                sourceInstanceId: card.id, sourceTemplateId: 'carnage_crimson_chaos',
                                triggerKey: 'symbiote_sac', order: 0,
                            } }),
                        ];
                    },
                },
            },
            choices: {
                incarnate_target: {
                    name: 'Carnage: return target creature card with mana value 3 or less from your graveyard',
                    validateAnswer: (state, _choice, answer, chooserId) => {
                        const t = (answer as { target?: unknown })?.target;
                        if (typeof t !== 'string') return 'Answer must be { target: <your graveyard creature id, MV≤3> }.';
                        const c = (state.fields.graveyard[chooserId] || []).find(x => x.id === t);
                        return c && getCardBehavior(getMtgDsl(), c).types.includes('creature') && manaValue(getCardBehavior(getMtgDsl(), c)) <= 3
                            ? true : `'${t}' is not a creature card with mana value 3 or less in your graveyard.`;
                    },
                    enumerateAnswers: (state, choice) => {
                        const ch = choice.counters?.chooser as string;
                        return (state.fields.graveyard[ch] || [])
                            .filter(c => getCardBehavior(getMtgDsl(), c).types.includes('creature') && manaValue(getCardBehavior(getMtgDsl(), c)) <= 3)
                            .map(c => ({ target: c.id }));
                    },
                    resolveChoice: (state, _choice, answer) =>
                        stampTriggerTargets(state, abilityTemplateId('carnage_crimson_chaos', 'incarnate'), [(answer as { target: string }).target]),
                },
            },
        } satisfies MtgCardDef;
