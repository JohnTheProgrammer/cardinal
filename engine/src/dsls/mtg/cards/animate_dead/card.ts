import { findEntity } from '../../../../engine/index.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { reanimateAndAttach, targetCreatureCardInGraveyard } from '../../utils.js';

/**
         * Animate Dead — {1}{B} Enchantment — Aura. Reanimates the enchanted
         * creature card under your control and gives it −1/−0 (an aura:true
         * modifier keyed to attachedTo, the Monster Role shape). When the Aura
         * leaves, the creature's controller sacrifices it (sacrificeHostOnLeave).
         * The oracle "loses enchant-graveyard / gains enchant-battlefield" text
         * is the rules plumbing that lets the Aura survive attached to the
         * now-battlefield creature — modeled directly by attaching on resolution.
         */
export const animate_dead = {
            id: 'animate_dead', name: 'Animate Dead', types: ['enchantment'], manaCost: '1B',
            text: "Enchant creature card in a graveyard. When Animate Dead enters, if it's on the battlefield, it loses \"enchant creature card in a graveyard\" and gains \"enchant creature put onto the battlefield with this Aura.\" Return enchanted creature card to the battlefield under your control and attach this Aura to it. When Animate Dead leaves the battlefield, that creature's controller sacrifices it. Enchanted creature gets -1/-0.",
            colors: ['B'], subtypes: ['Aura'],
            validateTargets: targetCreatureCardInGraveyard(),
            resolveEffect: (state, instance, controllerId, targets) =>
                reanimateAndAttach(state, instance.id, controllerId, targets[0]!),
            sacrificeHostOnLeave: true,
            staticAbilities: ['animate_penalty'],
            modifiers: {
                animate_penalty: {
                    aura: true,
                    matchTarget: (state, source, target) => {
                        const src = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, source.id);
                        return (src?.entity as MtgCardInstance | undefined)?.counters?.attachedTo === target.id;
                    },
                    calculatePower: (base) => base - 1, // −1/−0
                },
            },
        } satisfies MtgCardDef;
