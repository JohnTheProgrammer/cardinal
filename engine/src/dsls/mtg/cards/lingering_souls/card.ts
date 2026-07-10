import { findEntity } from '../../../../engine/index.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { mintCreatureTokens } from '../../utils.js';

export const lingering_souls = {
            id: 'lingering_souls', name: 'Lingering Souls', types: ['sorcery'], manaCost: '2W',
            text: 'Create two 1/1 white Spirit creature tokens with flying. Flashback {1}{B}',
            graveyardCasting: { method: 'flashback', destination: 'exile' },
            alternateCosts: {
                flashback: {
                    name: 'Flashback {1}{B}', cost: { mana: '1B' },
                    available: (state, card) => {
                        const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, card.id);
                        return loc?.fieldName === 'graveyard' ? true : 'Flashback casts from the graveyard.';
                    },
                },
            },
            resolveEffect: (state, _i, controllerId, _targets) =>
                mintCreatureTokens(state, 'spirit_token_11', controllerId, 2),
        } satisfies MtgCardDef;
