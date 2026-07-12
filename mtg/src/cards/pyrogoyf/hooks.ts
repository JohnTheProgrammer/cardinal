/** Bespoke hooks for pyrogoyf — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity, getCardBehavior } from '@cardinal/engine/engine/index.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields, abilityTemplateId, choiceTemplateId } from '../../types.js';
import { calculatePower, cardTypeCountInGraveyards, currentSubtypes, expireSourceNotOnBattlefield, isCreatureNow, mintAbilityOnStack, postChoice, targetCreatureOrPlayer } from '../../utils.js';

export const modifiers: NonNullable<MtgCardDef['modifiers']> = {
                goyf_cda: {
                    layer: '7a',
                    calculatePower: (_b, state) => cardTypeCountInGraveyards(state, state.players),
                    calculateToughness: (_b, state) => cardTypeCountInGraveyards(state, state.players) + 1,
                },
            };

export const triggers: NonNullable<MtgCardDef['triggers']> = {
                flare: {
                    on: 'PERMANENT_ENTERED',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        const enteredId = action.payload?.entityId as string | undefined;
                        if (!enteredId) return [];
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller) return [];
                        const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, enteredId);
                        if (!loc || loc.fieldName !== 'battlefield' || loc.playerId !== controller) return [];
                        const entered = loc.entity as MtgCardInstance;
                        if (enteredId !== self.id && !currentSubtypes(state, entered).includes('Lhurgoyf')) return [];
                        if (!isCreatureNow(state, entered)) return [];
                        return postChoice(state, choiceTemplateId('pyrogoyf', 'aim'), controller, { shooter: enteredId }, index);
                    },
                },
            };

export const choices: NonNullable<MtgCardDef['choices']> = {
                aim: {
                    name: 'Pyrogoyf: the entering Lhurgoyf deals damage equal to its power to any target',
                    validateAnswer: (state, _choice, answer) => {
                        const t = (answer as { target?: unknown })?.target;
                        if (typeof t !== 'string') return 'Answer must be { target: <creature, planeswalker or player id> }.';
                        if (state.players.includes(t)) return true;
                        const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, t);
                        if (loc && loc.fieldName === 'battlefield') {
                            const b = getCardBehavior(getMtgDsl(), loc.entity as MtgCardInstance);
                            if (isCreatureNow(state, loc.entity as MtgCardInstance) || b.types.includes('planeswalker')) return true;
                        }
                        return `'${t}' is not a legal target.`;
                    },
                    resolveChoice: (state, choice, answer, chooserId) =>
                        mintAbilityOnStack(state, abilityTemplateId('pyrogoyf', 'flare_hit'),
                            choice.counters!.shooter as string, chooserId,
                            [(answer as { target: string }).target], choice.id,
                            { shooter: choice.counters!.shooter as string }),
                },
            };

export const abilities: NonNullable<MtgCardDef['abilities']> = {
                flare_hit: {
                    name: 'Pyrogoyf: damage equal to its power to the chosen target',
                    activated: false,
                    validateTargets: targetCreatureOrPlayer,
                    resolveEffect: (state, instance, _c, targets) => {
                        const shooter = instance.counters?.shooter as string;
                        const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, shooter);
                        if (!loc || loc.fieldName !== 'battlefield') return [];
                        const amount = calculatePower(state, loc.entity as MtgCardInstance);
                        return amount > 0
                            ? [{ type: 'DAMAGE_TARGET', payload: { targetId: targets[0]!, amount, sourceId: shooter } }]
                            : [];
                    },
                },
            };
