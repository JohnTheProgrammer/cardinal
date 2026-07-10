import { MtgCardDef } from '../../types.js';
import { chosenOptions, targetCreatureOrPlayer } from '../../utils.js';

/**
         * Burst Lightning — Kicker {4}: the first optional additional cost.
         * The kick decision is FRONT-LOADED into the cast payload (the choice
         * criterion: the caster knows at announcement), persisted on the stack
         * object, and read back at resolution.
         */
export const burst_lightning = {
            id: 'burst_lightning', name: 'Burst Lightning', types: ['instant'], manaCost: 'R',
            text: 'Kicker {4}. Burst Lightning deals 2 damage to any target. If this spell was kicked, it deals 4 damage instead.',
            optionalCosts: { max: 1, options: { kicker: { cost: '4', name: 'Kicker {4}' } } },
            validateTargets: targetCreatureOrPlayer,
            resolveEffect: (_state, instance, _controller, targets) => [
                { type: 'DAMAGE_TARGET', payload: {
                    targetId: targets[0]!,
                    amount: chosenOptions(instance).includes('kicker') ? 4 : 2,
                    sourceId: instance.id,
                } },
            ],
        } satisfies MtgCardDef;
