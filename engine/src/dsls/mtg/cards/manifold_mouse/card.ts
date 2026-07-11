import { findEntity, getCardBehavior } from '../../../../engine/index.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields, abilityTemplateId, choiceTemplateId } from '../../types.js';
import { chosenOptions, expireSourceNotOnBattlefield, mintAbilityOnStack, mintCreatureTokens, postChoice, registerModifier, targetCreature } from '../../utils.js';

/**
         * Manifold Mouse — Offspring {2} (pay {2} more → enters with a 1/1
         * token COPY of itself, via printed-value overrides); "at the
         * beginning of combat on your turn, target Mouse you control gains
         * your choice of double strike or trample until end of turn."
         *
         * The begin-combat trigger keys on the MOVE_TO_NEXT_PHASE engine event
         * (reacting to engine events is a supported pattern), and both the
         * target AND the mode are chosen when it fires — the SEVENTH
         * pending-choice client, following the Screaming Nemesis composition:
         * choice → respondable ability on the stack → UEOT keyword grant. No
         * Mouse controlled → the trigger posts nothing (CR 603.3c).
         */
export const manifold_mouse = {
            id: 'manifold_mouse', name: 'Manifold Mouse', types: ['creature'], manaCost: '1R',
            text: 'Offspring {2}. At the beginning of combat on your turn, target Mouse you control gains your choice of double strike or trample until end of turn.',
            subtypes: ['Mouse', 'Soldier'], power: 1, toughness: 2,
            optionalCosts: { max: 1, options: { offspring: { cost: '2', name: 'Offspring {2}' } } },
            resolveSpell: (state, instance, controllerId, targets) => {
                const actions = getMtgDsl().cardTypes!.creature!.resolveSpell!(state, instance, controllerId, targets);
                if (chosenOptions(instance).includes('offspring')) {
                    actions.push(...mintCreatureTokens(state, 'manifold_mouse', controllerId, 1,
                        { overrides: { power: 1, toughness: 1 } }));
                }
                return actions;
            },
            triggers: {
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
            },
            choices: {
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
            },
            abilities: {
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
            },
            modifiers: {
                grant_trample: { grantKeywords: ['trample'], untilEndOfTurn: true },
                grant_double_strike: { grantKeywords: ['doubleStrike'], untilEndOfTurn: true },
            },
        } satisfies MtgCardDef;
