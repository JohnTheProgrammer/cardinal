import { MtgCardDef } from '../../types.js';
import { gainLife, mintCreatureTokens } from '../../utils.js';

export const thopter_foundry = {
            id: 'thopter_foundry', name: 'Thopter Foundry', types: ['artifact'], manaCost: '(WB)U',
            text: '{1}, Sacrifice a nontoken artifact: Create a 1/1 blue Thopter artifact creature token with flying. You gain 1 life.',
            abilities: {
                forge: {
                    name: 'Thopter Foundry: sacrifice a nontoken artifact, make a Thopter', manaCost: '1',
                    costComponents: { sacrifice: { count: 1, type: 'artifact', nontoken: true } },
                    resolveEffect: (state, instance, controllerId, _targets) => [
                        ...mintCreatureTokens(state, 'thopter_token', controllerId, 1),
                        ...gainLife(state, controllerId, 1),
                    ],
                },
            },
        } satisfies MtgCardDef;
