import { findEntity, getCardBehavior } from '../../../../engine/index.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { cardColors, destroyPermanent, targetCreature } from '../../utils.js';

export const snuff_out = {
            id: 'snuff_out', name: 'Snuff Out', types: ['instant'], manaCost: '3B',
            text: "If you control a Swamp, you may pay 4 life rather than pay this spell's mana cost. Destroy target nonblack creature. It can't be regenerated.",
            alternateCosts: {
                free: {
                    name: 'Pay 4 life',
                    available: (state, _card, casterId) =>
                        (state.fields.battlefield[casterId] || []).some(c =>
                            (getCardBehavior(getMtgDsl(), c).subtypes ?? []).includes('Swamp'))
                            ? true : "Snuff Out's life cost requires controlling a Swamp.",
                    cost: { life: 4 },
                },
            },
            validateTargets: (state, targets, casterId) => {
                const base = targetCreature('a creature on the battlefield')(state, targets, casterId);
                if (base !== true) return base;
                const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, targets[0]!)!;
                if (cardColors(getCardBehavior(getMtgDsl(), loc.entity as MtgCardInstance)).includes('B')) {
                    return `'${(loc.entity as MtgCardInstance).name}' is black.`;
                }
                return true;
            },
            // "It can't be regenerated" — regeneration doesn't exist in this
            // pool; the clause is vacuously enforced.
            resolveEffect: (state, _i, _c, targets) => destroyPermanent(state, targets[0]!),
        } satisfies MtgCardDef;
