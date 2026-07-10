import { findEntity, getCardBehavior } from '../../../../engine/index.js';
import { GameAction } from '../../../../engine/types.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields, abilityTemplateId, choiceTemplateId } from '../../types.js';
import { expireSourceNotOnBattlefield, mintAbilityOnStack, postChoice, targetCreatureOrPlayer } from '../../utils.js';
import { modifyCounter } from '../../writes.js';

/**
         * Screaming Nemesis — 3/3 Haste: "Whenever this creature is dealt
         * damage, it deals that much damage to any other target. If a player
         * is dealt damage this way, they can't gain life for the rest of the
         * game."
         *
         * The trigger observes DAMAGE_DEALT (the promotion this card forced).
         * Its target is chosen when the trigger fires — mid-resolution, so a
         * PENDING CHOICE (sixth client) — and the choice then mints the
         * reflection as a respondable ability ON THE STACK with the chosen
         * target: full composition, so opponents can respond and the ordinary
         * fizzle rule applies if the target escapes. The can't-gain-life brand
         * is a dormant per-player flag (no life gain exists in the pool yet).
         */
export const screaming_nemesis = {
            id: 'screaming_nemesis', name: 'Screaming Nemesis', types: ['creature'], manaCost: '2R',
            text: 'Haste. Whenever Screaming Nemesis is dealt damage, it deals that much damage to any other target. If a player is dealt damage this way, they can\'t gain life for the rest of the game.',
            subtypes: ['Spirit'], power: 3, toughness: 3, haste: true,
            triggers: {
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
            },
            choices: {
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
            },
            abilities: {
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
            },
        } satisfies MtgCardDef;
