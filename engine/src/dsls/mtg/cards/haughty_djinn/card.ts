import { findEntity, getCardBehavior } from '../../../../engine/index.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';

/**
         * Haughty Djinn — Flying, power-star/4: "power is equal to the number
         * of instant and sorcery cards in your graveyard" (a CDA — a modifier
         * that ignores its base, layer 7a) and "instant and sorcery spells you
         * cast cost {1} less" (the first EXTERNAL cost reduction, riding the
         * staticAbilities registration — its lifetime is the Djinn's, ended by
         * the liveness sweep like any modifier).
         */
export const haughty_djinn = {
            id: 'haughty_djinn', name: 'Haughty Djinn', types: ['creature'], manaCost: '1UU',
            text: 'Flying. Haughty Djinn\'s power is equal to the number of instant and sorcery cards in your graveyard. Instant and sorcery spells you cast cost {1} less to cast.',
            subtypes: ['Djinn'], power: 0, toughness: 4, flying: true,
            staticAbilities: ['power_cda', 'spell_discount'],
            modifiers: {
                power_cda: {
                    layer: '7a',
                    calculatePower: (_base, state, target) => {
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, target.id)?.playerId;
                        if (!controller) return 0;
                        return (state.fields.graveyard[controller] || []).filter(c => {
                            const b = getCardBehavior(getMtgDsl(), c);
                            return b.types.includes('instant') || b.types.includes('sorcery');
                        }).length;
                    },
                },
                spell_discount: {
                    reduceCost: (state, card, casterId, effect) => {
                        const srcLoc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, effect.sourceInstanceId);
                        if (!srcLoc || srcLoc.fieldName !== 'battlefield' || srcLoc.playerId !== casterId) return 0;
                        const b = getCardBehavior(getMtgDsl(), card);
                        return (b.types.includes('instant') || b.types.includes('sorcery')) ? 1 : 0;
                    },
                },
            },
        } satisfies MtgCardDef;
