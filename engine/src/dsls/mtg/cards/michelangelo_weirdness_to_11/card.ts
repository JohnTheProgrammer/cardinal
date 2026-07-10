import { findEntity } from '../../../../engine/index.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { expireSourceNotOnBattlefield, mintCreatureTokens } from '../../utils.js';

/**
         * Michelangelo, Weirdness to 11 — {1}{G} 1/1 Legendary. ETB creates a
         * Mutagen artifact token. Static: "if one or more +1/+1 counters would be
         * put on a creature you control, that many PLUS ONE instead" — the NEW
         * `mutant_might` source-anchored replacement (the quantum_draw "plus one"
         * shape, marked to break the loop). Legendary ⇒ one per player, so the
         * single marker is exact.
         */
export const michelangelo_weirdness_to_11 = {
            id: 'michelangelo_weirdness_to_11', name: 'Michelangelo, Weirdness to 11', types: ['creature'], manaCost: '1G',
            text: 'When Michelangelo enters, create a Mutagen token. (It\'s an artifact with "{1}, {T}, Sacrifice this token: Put a +1/+1 counter on target creature. Activate only as a sorcery.")\nIf one or more +1/+1 counters would be put on a creature you control, that many plus one +1/+1 counters are put on it instead.',
            supertypes: ['Legendary'], colors: ['G'], subtypes: ['Mutant', 'Ninja', 'Turtle'], power: 1, toughness: 1,
            replacements: ['mutant_might'],
            triggers: {
                spawn: {
                    on: 'PERMANENT_ENTERED',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        if ((action.payload?.entityId as string | undefined) !== self.id) return [];
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller) return [];
                        return mintCreatureTokens(state, 'mutagen_token', controller, 1, { uniq: index });
                    },
                },
            },
        } satisfies MtgCardDef;
