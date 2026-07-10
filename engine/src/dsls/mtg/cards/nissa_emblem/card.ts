import { findEntity } from '../../../../engine/index.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { currentTypes } from '../../utils.js';

/** Nissa's −8 emblem: "Lands you control have indestructible" — a
         *  controller-scoped land anthem (the Urborg aura shape, gated on the
         *  target land being controlled by the emblem's owner). */
export const nissa_emblem = {
            id: 'nissa_emblem', name: 'Emblem — Nissa, Who Shakes the World', types: ['emblem'],
            text: 'Lands you control have indestructible.',
            staticAbilities: ['bedrock'],
            modifiers: {
                bedrock: {
                    aura: true,
                    matchTarget: (state, source, target) => {
                        if (!currentTypes(state, target).includes('land')) return false;
                        const owner = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, source.id)?.playerId;
                        const tc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, target.id)?.playerId;
                        return !!owner && tc === owner;
                    },
                    grantKeywords: ['indestructible'],
                },
            },
        } satisfies MtgCardDef;
