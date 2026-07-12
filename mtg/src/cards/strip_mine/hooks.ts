/** Bespoke hooks for strip_mine — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity, getCardBehavior } from '@cardinal/engine/engine/index.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { destroyPermanent } from '../../utils.js';

export const abilities: NonNullable<MtgCardDef['abilities']> = {
                strip: {
                    name: 'Strip Mine: destroy target land', tapCost: true, sacrificeSourceCost: true,
                    validateTargets: (state, targets) => {
                        const loc = targets.length === 1 ? findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, targets[0]!) : null;
                        return (loc && loc.fieldName === 'battlefield'
                            && getCardBehavior(getMtgDsl(), loc.entity as MtgCardInstance).types.includes('land'))
                            ? true : 'Requires exactly one target land.';
                    },
                    resolveEffect: (state, _i, _c, targets) => destroyPermanent(state, targets[0]!),
                },
            };
