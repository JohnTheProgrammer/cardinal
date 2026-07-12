/** Bespoke hooks for snuff_out — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity, getCardBehavior } from '@cardinal/engine/engine/index.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { cardColors, destroyPermanent, targetCreature } from '../../utils.js';

export const alternateCosts: NonNullable<MtgCardDef['alternateCosts']> = {
                free: {
                    name: 'Pay 4 life',
                    available: (state, _card, casterId) =>
                        (state.fields.battlefield[casterId] || []).some(c =>
                            (getCardBehavior(getMtgDsl(), c).subtypes ?? []).includes('Swamp'))
                            ? true : "Snuff Out's life cost requires controlling a Swamp.",
                    cost: { life: 4 },
                },
            };

export const validateTargets: NonNullable<MtgCardDef['validateTargets']> = (state, targets, casterId) => {
                const base = targetCreature('a creature on the battlefield')(state, targets, casterId);
                if (base !== true) return base;
                const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, targets[0]!)!;
                if (cardColors(getCardBehavior(getMtgDsl(), loc.entity as MtgCardInstance)).includes('B')) {
                    return `'${(loc.entity as MtgCardInstance).name}' is black.`;
                }
                return true;
            };

            // "It can't be regenerated" — regeneration doesn't exist in this
            // pool; the clause is vacuously enforced.
export const resolveEffect: NonNullable<MtgCardDef['resolveEffect']> = (state, _i, _c, targets) => destroyPermanent(state, targets[0]!);
