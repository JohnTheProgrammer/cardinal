import { MtgCardDef } from '../../types.js';
import { mintAttachedToken, registerModifier, targetCreature } from '../../utils.js';

/**
         * Monstrous Rage — "Target creature gets +2/+0 until end of turn.
         * Create a Monster Role token attached to it." The pump ends at
         * cleanup; the Role (and its +1/+1 and trample) PERSISTS — a permanent.
         */
export const monstrous_rage = {
            id: 'monstrous_rage', name: 'Monstrous Rage', types: ['instant'], manaCost: 'R',
            text: 'Target creature gets +2/+0 until end of turn. Create a Monster Role token attached to it.',
            validateTargets: targetCreature('a creature on the battlefield'),
            resolveEffect: (state, instance, controllerId, targets) => {
                const t = targets[0]!;
                return [
                    ...registerModifier(state, { key: 'rage_pump', sourceTemplateId: 'monstrous_rage', sourceInstanceId: instance.id, targetId: t }),
                    ...mintAttachedToken(state, 'monster_role', controllerId, t),
                ];
            },
            modifiers: {
                rage_pump: { calculatePower: (base) => base + 2, untilEndOfTurn: true },
            },
        } satisfies MtgCardDef;
