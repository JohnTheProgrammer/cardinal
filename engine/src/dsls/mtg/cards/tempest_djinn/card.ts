import { findEntity, getCardBehavior } from '../../../../engine/index.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';

/**
         * Tempest Djinn — 0/4 Flying, "gets +1/+0 for each basic Island you
         * control." The first PRINTED static ability: registered via
         * `staticAbilities` on battlefield entry as a self-targeting modifier
         * (permanent, unlike until-end-of-turn buffs — the liveness sweep ends
         * it when the Djinn leaves play), and the first card to READ the
         * supertype/subtype data that lands have carried inert until now.
         */
export const tempest_djinn = {
            id: 'tempest_djinn', name: 'Tempest Djinn', types: ['creature'], manaCost: 'UUU',
            text: 'Flying. Tempest Djinn gets +1/+0 for each basic Island you control.',
            subtypes: ['Djinn'], power: 0, toughness: 4, flying: true,
            staticAbilities: ['island_boost'],
            modifiers: {
                island_boost: {
                    calculatePower: (base, state, target) => {
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, target.id)?.playerId;
                        if (!controller) return base;
                        const islands = (state.fields.battlefield[controller] || []).filter(c => {
                            const b = getCardBehavior(getMtgDsl(), c);
                            return (b.supertypes ?? []).includes('Basic') && (b.subtypes ?? []).includes('Island');
                        }).length;
                        return base + islands;
                    },
                },
            },
        } satisfies MtgCardDef;
