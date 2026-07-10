import { MtgCardDef } from '../../types.js';
import { gainLife } from '../../utils.js';

export const pest_token = {
            id: 'pest_token', name: 'Pest', types: ['creature'], isToken: true,
            text: 'When this token dies, you gain 1 life.', colors: ['B', 'G'], subtypes: ['Pest'], power: 1, toughness: 1,
            triggers: {
                morsel: {
                    on: 'CREATURE_DIED',
                    looksBack: true,
                    handle: (state, self, action, _index) => {
                        if ((action.payload?.entityId as string | undefined) !== self.id) return [];
                        const controller = action.payload?.controllerId as string | undefined;
                        return controller ? gainLife(state, controller, 1) : [];
                    },
                },
            },
        } satisfies MtgCardDef;
