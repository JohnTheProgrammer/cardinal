/** Bespoke hooks for screaming_nemesis — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity, getCardBehavior } from '@cardinal/engine/engine/index.js';
import { GameAction } from '@cardinal/engine/engine/types.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields, abilityTemplateId, choiceTemplateId } from '../../types.js';
import { expireSourceNotOnBattlefield, mintAbilityOnStack, postChoice, targetCreatureOrPlayer } from '../../utils.js';
import { modifyCounter } from '../../writes.js';

export const triggers: NonNullable<MtgCardDef['triggers']> = {
                scream: {
                    on: 'DAMAGE_DEALT',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        if ((action.payload?.targetId as string | undefined) !== self.id) return [];
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller) return [];
                        const amount = action.payload!.amount as number;
                        return postChoice(state, choiceTemplateId('screaming_nemesis', 'reflect'), controller, {
                            amount, source: self.id,
                        }, index);
                    },
                },
            };

export const choices: NonNullable<MtgCardDef['choices']> = {
                reflect: {
                    name: 'Screaming Nemesis: deal that much damage to any other target',
                    validateAnswer: (state, choice, answer) => {
                        const t = (answer as { target?: unknown })?.target;
                        if (typeof t !== 'string') return 'Answer must be { target: <creature or player id> }.';
                        if (t === choice.counters?.source) return 'Screaming Nemesis must pick an OTHER target.';
                        if (state.players.includes(t)) return true;
                        const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, t);
                        if (loc && loc.fieldName === 'battlefield'
                            && getCardBehavior(getMtgDsl(), loc.entity as MtgCardInstance).types.includes('creature')) {
                            return true;
                        }
                        return `'${t}' is not a legal target.`;
                    },
                    resolveChoice: (state, choice, answer, chooserId) => {
                        // The chosen reflection goes ON THE STACK as an ability —
                        // respondable, and target re-validated at resolution.
                        return mintAbilityOnStack(state,
                            abilityTemplateId('screaming_nemesis', 'reflect_hit'),
                            choice.counters!.source as string, chooserId,
                            [(answer as { target: string }).target],
                            choice.id,
                            { amount: choice.counters!.amount as number });
                    },
                },
            };

export const abilities: NonNullable<MtgCardDef['abilities']> = {
                // The reflection stack-object (mint-only). Its target was chosen
                // by the reflect choice; fizzles by the ordinary rule.
                reflect_hit: {
                    name: 'Screaming Nemesis: reflect that much damage to the chosen target',
                    activated: false,
                    validateTargets: targetCreatureOrPlayer,
                    resolveEffect: (state, instance, _controller, targets) => {
                        const t = targets[0]!;
                        const amount = (instance.counters?.['amount'] as number | undefined) ?? 0;
                        const actions: GameAction[] = [
                            { type: 'DAMAGE_TARGET', payload: { targetId: t, amount, sourceId: instance.counters?.source } },
                        ];
                        if (state.players.includes(t)) {
                            actions.push(modifyCounter({ counterId: 'cant_gain_life', playerId: t, operation: 'set', value: true }));
                        }
                        return actions;
                    },
                },
            };
