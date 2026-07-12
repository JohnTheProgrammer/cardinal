/** Bespoke hooks for wasteland — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity, getCardBehavior } from '@cardinal/engine/engine/index.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { destroyPermanent } from '../../utils.js';

export const abilities: NonNullable<MtgCardDef['abilities']> = {
                waste: {
                    name: 'Wasteland: destroy target nonbasic land', tapCost: true, sacrificeSourceCost: true,
                    validateTargets: (state, targets) => {
                        const loc = targets.length === 1 ? findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, targets[0]!) : null;
                        if (!loc || loc.fieldName !== 'battlefield') return 'Requires exactly one target land.';
                        const b = getCardBehavior(getMtgDsl(), loc.entity as MtgCardInstance);
                        if (!b.types.includes('land')) return 'Requires exactly one target land.';
                        if ((b.supertypes ?? []).includes('Basic')) return `'${(loc.entity as MtgCardInstance).name}' is a basic land.`;
                        return true;
                    },
                    resolveEffect: (state, _i, _c, targets) => destroyPermanent(state, targets[0]!),
                },
            };
