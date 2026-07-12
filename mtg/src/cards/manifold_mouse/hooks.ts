/** Bespoke hooks for manifold_mouse — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity, getCardBehavior } from '@cardinal/engine/engine/index.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields, abilityTemplateId, choiceTemplateId } from '../../types.js';
import { chosenOptions, expireSourceNotOnBattlefield, mintAbilityOnStack, mintCreatureTokens, postChoice, registerModifier, targetCreature } from '../../utils.js';

export const resolveSpell: NonNullable<MtgCardDef['resolveSpell']> = (state, instance, controllerId, targets) => {
                const actions = getMtgDsl().cardTypes!.creature!.resolveSpell!(state, instance, controllerId, targets);
                if (chosenOptions(instance).includes('offspring')) {
                    actions.push(...mintCreatureTokens(state, 'manifold_mouse', controllerId, 1,
                        { overrides: { power: 1, toughness: 1 } }));
                }
                return actions;
            };

export const triggers: NonNullable<MtgCardDef['triggers']> = {
                combat_mode: {
                    on: 'MOVE_TO_NEXT_PHASE',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        if (action.payload?.phaseId !== 'combat_start') return [];
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller || state.turnState.activePlayerId !== controller) return [];
                        const hasMouse = (state.fields.battlefield[controller] || []).some(c =>
                            (getCardBehavior(getMtgDsl(), c).subtypes ?? []).includes('Mouse'));
                        if (!hasMouse) return [];
                        return postChoice(state, choiceTemplateId('manifold_mouse', 'combat_mode'), controller, { source: self.id }, index);
                    },
                },
            };

export const choices: NonNullable<MtgCardDef['choices']> = {
                combat_mode: {
                    name: 'Manifold Mouse: target Mouse gains double strike or trample until end of turn',
                    text: 'Target Mouse you control gains your choice of double strike or trample until end of turn.',
                    // Authored enumeration (batch-5 pool sweep, task #6): the answer
                    // key is not soup-brewable — latent-unanswerable until enumerated.
                    enumerateAnswers: (state, _choice, chooserId) =>
                        (state.fields.battlefield[chooserId] || []).flatMap(c =>
                            [{ mode: 'doubleStrike', target: c.id }, { mode: 'trample', target: c.id }]),
                    validateAnswer: (state, _choice, answer, chooserId) => {
                        const a = answer as { mode?: unknown; target?: unknown };
                        if (a?.mode !== 'doubleStrike' && a?.mode !== 'trample') {
                            return "Answer must be { mode: 'doubleStrike' | 'trample', target: <Mouse you control> }.";
                        }
                        if (typeof a.target !== 'string') return 'Answer must name a target Mouse.';
                        return targetCreature('a Mouse you control', { controller: 'self', subtypes: ['Mouse'] })(state, [a.target], chooserId);
                    },
                    resolveChoice: (state, choice, answer, chooserId) =>
                        mintAbilityOnStack(state,
                            abilityTemplateId('manifold_mouse', 'grant_mode'),
                            choice.counters!.source as string, chooserId,
                            [(answer as { target: string }).target],
                            choice.id,
                            { mode: (answer as { mode: string }).mode }),
                },
            };

export const abilities: NonNullable<MtgCardDef['abilities']> = {
                grant_mode: {
                    name: 'Manifold Mouse: grant double strike or trample until end of turn',
                    activated: false,
                    validateTargets: targetCreature('a Mouse you control', { controller: 'self', subtypes: ['Mouse'] }),
                    resolveEffect: (state, instance, _controller, targets) => {
                        const mode = (instance.counters?.['mode'] as string | undefined) === 'trample'
                            ? 'grant_trample' : 'grant_double_strike';
                        return registerModifier(state, {
                            key: mode, sourceTemplateId: 'manifold_mouse',
                            sourceInstanceId: (instance.counters?.source as string | undefined) ?? instance.id,
                            targetId: targets[0]!,
                        });
                    },
                },
            };
