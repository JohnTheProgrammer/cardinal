import { findEntity, getCardBehavior } from '../../../../engine/index.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { expireSourceNotOnBattlefield, mintCreatureTokens, warpKit } from '../../utils.js';

/** Pinnacle Emissary — a warp Robot that makes a Drone on each artifact
         *  spell you cast (watches SPELL_CAST, so warp/prepared casts count too). */
export const pinnacle_emissary = {
            id: 'pinnacle_emissary', name: 'Pinnacle Emissary', types: ['artifact', 'creature'], manaCost: '1UR',
            text: 'Whenever you cast an artifact spell, create a 1/1 colorless Drone artifact creature token with flying and "This token can block only creatures with flying."\nWarp {U/R}',
            subtypes: ['Robot'], power: 3, toughness: 3,
            alternateCosts: {
                warp: { name: 'Warp {U/R}', cost: { mana: '(UR)' } },
            },
            triggers: {
                ...warpKit('pinnacle_emissary'),
                assemble: {
                    on: 'SPELL_CAST',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller || action.payload?.playerId !== controller) return [];
                        const castId = action.payload?.cardId as string | undefined;
                        const cast = castId ? findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, castId) : null;
                        if (!cast || !getCardBehavior(getMtgDsl(), cast.entity as MtgCardInstance).types.includes('artifact')) return [];
                        return mintCreatureTokens(state, 'drone_token', controller, 1, { uniq: index });
                    },
                },
            },
        } satisfies MtgCardDef;
