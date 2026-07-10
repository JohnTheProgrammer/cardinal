import { findEntity, getCardBehavior } from '../../../../engine/index.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { destroyPermanent } from '../../utils.js';

export const strip_mine = {
            id: 'strip_mine', name: 'Strip Mine', types: ['land'],
            text: '{T}: Add {C}. {T}, Sacrifice this land: Destroy target land.',
            manaAbilities: { c: { produces: 'C' } },
            abilities: {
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
            },
        } satisfies MtgCardDef;
