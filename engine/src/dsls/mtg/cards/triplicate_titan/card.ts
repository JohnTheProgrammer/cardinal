import { findEntity } from '../../../../engine/index.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { mintCreatureTokens } from '../../utils.js';

export const triplicate_titan = {
            id: 'triplicate_titan', name: 'Triplicate Titan', types: ['artifact', 'creature'], manaCost: '9',
            text: 'Flying, vigilance, trample. When this creature dies, create a 3/3 Golem with flying, a 3/3 Golem with vigilance, and a 3/3 Golem with trample.',
            colors: [], subtypes: ['Golem'], power: 9, toughness: 9, flying: true, vigilance: true, trample: true,
            handleDeath: (state, instance) => {
                const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, instance.id)?.playerId ?? (instance.owner as string | undefined);
                if (!controller) return [];
                // Different templates → distinct ids (the token id carries the
                // template), so three sibling mints don't collide.
                return [
                    ...mintCreatureTokens(state, 'golem_flying_token', controller, 1),
                    ...mintCreatureTokens(state, 'golem_vigilance_token', controller, 1),
                    ...mintCreatureTokens(state, 'golem_trample_token', controller, 1),
                ];
            },
        } satisfies MtgCardDef;
