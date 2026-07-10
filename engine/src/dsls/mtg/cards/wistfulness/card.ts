import { findEntity, getCardBehavior } from '../../../../engine/index.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields, abilityTemplateId, choiceTemplateId } from '../../types.js';
import { chosenMethod, enumerateIdCombinations, expireSourceNotOnBattlefield, mintAbilityOnStack, postChoice } from '../../utils.js';
import { moveEntity } from '../../writes.js';

export const wistfulness = {
            id: 'wistfulness', name: 'Wistfulness', types: ['creature'], manaCost: '3(GU)(GU)',
            text: 'Evoke {G/U}{G/U}\nWhen this creature enters, if {G}{G} was spent to cast it, exile target artifact or enchantment an opponent controls.\nWhen this creature enters, if {U}{U} was spent to cast it, draw two cards, then discard a card.',
            subtypes: ['Elemental', 'Incarnation'], power: 6, toughness: 5,
            tracksColorsSpent: true,
            // Evoke pays the hybrid pips WITHOUT the {3} generic; the pips spent
            // still populate pipsSpent, so the {G}{G}/{U}{U} ETB modes fire.
            alternateCosts: {
                evoke: { name: 'Evoke {G/U}{G/U}', cost: { mana: '(GU)(GU)' } },
            },
            triggers: {
                uproot: {
                    on: 'PERMANENT_ENTERED',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        if ((action.payload?.entityId as string | undefined) !== self.id) return [];
                        const pips = (self.counters?.pipsSpent as string | undefined) ?? '';
                        if ([...pips].filter(c => c === 'G').length < 2) return [];
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller) return [];
                        // "exile TARGET artifact or enchantment an opponent controls" — a
                        // targeted trigger with no legal target is removed on trigger (CR
                        // 603.3c/608.2b: "fail to find"). Skip posting the choice when no
                        // opponent controls one, else it deadlocks (no target, no decline arm).
                        const hasTarget = state.players.some(p => p !== controller
                            && (state.fields.battlefield[p] ?? []).some(c => {
                                const b = getCardBehavior(getMtgDsl(), c);
                                return b.types.includes('artifact') || b.types.includes('enchantment');
                            }));
                        if (!hasTarget) return [];
                        return postChoice(state, choiceTemplateId('wistfulness', 'uproot'), controller, { source: self.id }, index);
                    },
                },
                muse: {
                    on: 'PERMANENT_ENTERED',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        if ((action.payload?.entityId as string | undefined) !== self.id) return [];
                        const pips = (self.counters?.pipsSpent as string | undefined) ?? '';
                        if ([...pips].filter(c => c === 'U').length < 2) return [];
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller) return [];
                        return mintAbilityOnStack(state, abilityTemplateId('wistfulness', 'muse_do'), self.id, controller, [], index);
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
                        return mintAbilityOnStack(state, abilityTemplateId('wistfulness', 'sacrifice'), self.id, controller, [], index);
                    },
                },
            },
            choices: {
                uproot: {
                    name: 'Wistfulness: exile target artifact or enchantment an opponent controls',
                    validateAnswer: (state, choice, answer) => {
                        const t = (answer as { target?: unknown })?.target;
                        if (typeof t !== 'string') return 'Answer must be { target: <artifact or enchantment id> }.';
                        const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, t);
                        if (!loc || loc.fieldName !== 'battlefield') return `'${t}' is not on the battlefield.`;
                        if (loc.playerId === findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, choice.counters!.source as string)?.playerId)
                            return 'Target must be controlled by an opponent.';
                        const b = getCardBehavior(getMtgDsl(), loc.entity as MtgCardInstance);
                        return (b.types.includes('artifact') || b.types.includes('enchantment')) ? true
                            : `'${t}' is not an artifact or enchantment.`;
                    },
                    resolveChoice: (state, _choice, answer, _chooser) => {
                        const t = (answer as { target: string }).target;
                        const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, t);
                        if (!loc || loc.fieldName !== 'battlefield') return [];
                        const perm = loc.entity as MtgCardInstance;
                        return [moveEntity({ entityId: perm.id, toField: 'exile', toPlayerId: (perm.owner as string | undefined) ?? loc.playerId! })];
                    },
                },
                toss: {
                    name: 'Wistfulness: discard a card',
                    validateAnswer: (state, _choice, answer, chooserId) => {
                        const d = (answer as { discard?: unknown })?.discard;
                        if (!Array.isArray(d) || d.length !== 1 || typeof d[0] !== 'string') {
                            return 'Answer must be { discard: [<one card id from your hand>] }.';
                        }
                        if (!(state.fields.hand[chooserId] || []).some(c => c.id === d[0])) {
                            return `'${d[0]}' is not in your hand.`;
                        }
                        return true;
                    },
                    // `{discard: [one hand id]}` — a single-element ARRAY the generic
                    // soup can't brew; enumerate one answer per hand card.
                    enumerateAnswers: (state, _choice, chooserId) => {
                        const hand = (state.fields.hand[chooserId] || []).map(c => c.id);
                        return enumerateIdCombinations(hand, 1).map(discard => ({ discard }));
                    },
                    resolveChoice: (_state, _choice, answer, chooserId) => [
                        { type: 'DISCARD_CARD', payload: { playerId: chooserId, cardId: (answer as { discard: string[] }).discard[0] } },
                    ],
                },
            },
            abilities: {
                muse_do: {
                    name: 'Wistfulness: draw two cards, then discard a card',
                    activated: false,
                    resolveEffect: (state, _instance, controllerId, _t) => [
                        { type: 'DRAW_CARD', payload: { playerId: controllerId, count: 2 } },
                        ...postChoice(state, choiceTemplateId('wistfulness', 'toss'), controllerId, {}, `${controllerId}_wistful`),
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
