import { findEntity } from '../../../../engine/index.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { mintCreatureTokens } from '../../utils.js';

/**
         * Worldspine Wurm — {8}{G}{G}{G} 15/15 Wurm, trample. "When this
         * creature dies, create three 5/5 green Wurm tokens with trample. When
         * Worldspine Wurm is put into a graveyard from anywhere, shuffle it
         * into its owner's library." The death tokens are a handleDeath hook
         * (fired by CREATURE_DIED with last-known info, BEFORE the terminal
         * move); the shuffle-home is the existing printed self-replacement
         * `shuffleBackToLibrary` (Blightsteel Colossus) — a graveyard-bound
         * move from ANY zone is redirected to the library. Order is exact: on
         * death, handleDeath mints the three tokens, then the redirect shuffles
         * Worldspine home (never reaching the graveyard); a mill/discard makes
         * no tokens (no death) and shuffles home. No new machinery.
         */
export const worldspine_wurm = {
            id: 'worldspine_wurm', name: 'Worldspine Wurm', types: ['creature'], manaCost: '8GGG',
            text: 'Trample. When this creature dies, create three 5/5 green Wurm creature tokens with trample. When Worldspine Wurm is put into a graveyard from anywhere, shuffle it into its owner\'s library.',
            colors: ['G'], subtypes: ['Wurm'], power: 15, toughness: 15, trample: true,
            shuffleBackToLibrary: true,
            handleDeath: (state, instance) => {
                const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, instance.id)?.playerId
                    ?? (instance.owner as string | undefined);
                return controller ? mintCreatureTokens(state, 'wurm_token', controller, 3) : [];
            },
        } satisfies MtgCardDef;
