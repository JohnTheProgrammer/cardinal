import { findEntity, getCardBehavior, modifyEntityCounter } from '../../../../engine/index.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { registerModifier, targetCreature } from '../../utils.js';

/**
         * Manifold Key — first "another target" clause (the new `self` param
         * on validateTargets carries the activating permanent) and first
         * granted "can't be blocked" (an until-EOT modifier read by the
         * DECLARE_BLOCKERS guard through hasKeyword, like flying).
         */
export const manifold_key = {
            id: 'manifold_key', name: 'Manifold Key', types: ['artifact'], manaCost: '1',
            text: '{1}, {T}: Untap another target artifact. {3}, {T}: Target creature can\'t be blocked this turn.',
            abilities: {
                untap_artifact: {
                    name: 'Manifold Key: untap another artifact', text: '{1}, {T}: Untap another target artifact.',
                    manaCost: '1', tapCost: true,
                    validateTargets: (state, targets, _casterId, self) => {
                        if (targets.length !== 1) return 'Requires exactly one target artifact.';
                        const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, targets[0]!);
                        if (!loc || loc.fieldName !== 'battlefield'
                            || !getCardBehavior(getMtgDsl(), loc.entity as MtgCardInstance).types.includes('artifact')) {
                            return `'${targets[0]}' is not an artifact on the battlefield.`;
                        }
                        if (targets[0] === self?.sourceId) return 'Manifold Key must untap ANOTHER artifact, not itself.';
                        return true;
                    },
                    resolveEffect: (_state, _instance, _controller, targets) => [
                        modifyEntityCounter({ entityId: targets[0]!, counterKey: 'tapped', operation: 'set', value: false }),
                    ],
                },
                unblockable: {
                    name: "Manifold Key: can't be blocked", text: "{3}, {T}: Target creature can't be blocked this turn.",
                    manaCost: '3', tapCost: true,
                    validateTargets: targetCreature('a creature on the battlefield'),
                    resolveEffect: (state, instance, _controller, targets) =>
                        registerModifier(state, {
                            key: 'slip_through', sourceTemplateId: 'manifold_key',
                            sourceInstanceId: instance.counters!.source as string, targetId: targets[0]!,
                        }),
                },
            },
            modifiers: {
                slip_through: { grantKeywords: ['cantBeBlocked'], untilEndOfTurn: true },
            },
        } satisfies MtgCardDef;
