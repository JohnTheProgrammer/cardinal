import { findEntity } from '../../../../engine/index.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { currentSubtypes } from '../../utils.js';

/**
         * Kaito's +1 emblem — a emblem in the command zone (Jaya's emblem model):
         * an anthem giving the controller's Ninja creatures +1/+1. Untargetable,
         * never attacks/dies (now residing in the command zone).
         */
export const kaito_emblem = {
            id: 'kaito_emblem', name: 'Emblem — Kaito, Bane of Nightmares', types: ['emblem'],
            text: 'Ninjas you control get +1/+1.',
            staticAbilities: ['ninja_anthem'],
            modifiers: {
                ninja_anthem: {
                    aura: true, layer: '7c',
                    calculatePower: (base) => base + 1,
                    calculateToughness: (base) => base + 1,
                    matchTarget: (state, source, target) => {
                        const ctrl = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, source.id)?.playerId;
                        const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, target.id);
                        if (!ctrl || !loc || loc.fieldName !== 'battlefield' || loc.playerId !== ctrl) return false;
                        // EFFECTIVE subtypes: currentSubtypes is reentrancy-guarded
                        // (typeFoldInProgress), so reading the LIVE Ninja subtype here
                        // is safe — a reentrant fold of the same permanent returns its
                        // printed base. This lets Kaito, animated into a Ninja by his
                        // own CDA, be buffed by his own emblem (self-pump), and buffs
                        // any granted-Ninja, not just printed ones (Fallen Shinobi).
                        return currentSubtypes(state, loc.entity as MtgCardInstance).includes('Ninja');
                    },
                },
            },
        } satisfies MtgCardDef;
